using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using Secucode.Api.Auth;
using Secucode.Api.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.OpenApi.Models;
using Secucode.Api.Data;
using Secucode.Api.Features.Runner;
using Secucode.Api.Features.Attempts;
using Secucode.Api.Features.Grading;
using Secucode.Api.Features.Live;
using Secucode.Api.Features.Notifications;

namespace Secucode.Api;

public static class ServiceSetup
{
    public static IServiceCollection AddSecucodeApi(this IServiceCollection services, IConfiguration config)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.AddHttpContextAccessor();
        services.AddProblemDetails();
        // MediaPipe's face model is a .tflite file, which the default type map doesn't know (unknown types aren't served).
        var types = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
        types.Mappings[".tflite"] = "application/octet-stream";
        services.Configure<StaticFileOptions>(o => o.ContentTypeProvider = types);
        services.Configure<StaticFileOptions>(o => o.OnPrepareResponse = ctx =>
        {
            ctx.Context.Response.Headers.ContentSecurityPolicy = WebApp.ContentSecurityPolicy;
            if (ctx.File.Name == "index.html")
                ctx.Context.Response.Headers.CacheControl = "no-cache"; // hashed assets can cache; the page that names them can't
        });
        services.AddDbContext<AppDbContext>(o => o.UseMySql(config.GetConnectionString("Default"), DatabaseSetup.ServerVersion));
        services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        services.AddCors(o => o.AddDefaultPolicy(p => p
            .WithOrigins(config.GetSection("Cors:WebOrigins").Get<string[]>() ?? [])
            .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

        services.AddEndpointsApiExplorer();
        services.AddSwaggerGen(o =>
        {
            o.AddSecurityDefinition("Bearer", new OpenApiSecurityScheme { Type = SecuritySchemeType.Http, Scheme = "bearer", BearerFormat = "JWT" });
            o.AddSecurityRequirement(new OpenApiSecurityRequirement
            {
                [new OpenApiSecurityScheme { Reference = new OpenApiReference { Type = ReferenceType.SecurityScheme, Id = "Bearer" } }] = []
            });
        });
        services.AddOptions<JwtOptions>().Bind(config.GetSection("Jwt"))
            .Validate(o => Encoding.UTF8.GetByteCount(o.Key) >= 32, "Jwt:Key must be at least 32 bytes.")
            .ValidateOnStart();
        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
        services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IOptions<JwtOptions>, TimeProvider>((o, jwt, time) =>
            {
                o.MapInboundClaims = false; // keep "sub" as "sub"
                o.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidIssuer = jwt.Value.Issuer,
                    ValidAudience = jwt.Value.Audience,
                    IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Value.Key)),
                    ValidateIssuerSigningKey = true,
                    NameClaimType = "sub",
                    // Use the injected clock so tests can move time.
                    LifetimeValidator = (notBefore, expires, _, _) =>
                    {
                        var now = time.GetUtcNow().UtcDateTime;
                        return (notBefore is null || notBefore.Value <= now.AddMinutes(1)) && (expires is not null && expires.Value > now);
                    },
                };
                o.Events = new JwtBearerEvents
                {
                    // SignalR sends the token in the query string for WebSockets.
                    OnMessageReceived = ctx =>
                    {
                        var token = ctx.Request.Query["access_token"];
                        if (!string.IsNullOrEmpty(token) && ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                            ctx.Token = token;
                        return Task.CompletedTask;
                    },
                };
            });
        services.AddAuthorization(o => o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

        services.AddSingleton<TokenService>();
        services.AddSingleton<LoginThrottle>();
        services.AddScoped<Caller>();
        services.AddScoped<AuditWriter>();
        services.Configure<RunnerOptions>(config.GetSection("Runner"));
        services.AddSingleton<DockerCodeRunner>();
        services.AddSingleton<LocalCodeRunner>();
        services.AddSingleton<ICodeRunner>(sp =>
        {
            var o = sp.GetRequiredService<IOptions<RunnerOptions>>().Value;
            var docker = o.Mode.Equals("Docker", StringComparison.OrdinalIgnoreCase);
            return new QueuedCodeRunner(docker ? sp.GetRequiredService<DockerCodeRunner>() : sp.GetRequiredService<LocalCodeRunner>(), o.MaxAtOnce);
        });
        services.AddSingleton<TestRunner>();
        services.AddRateLimiter(o =>
        {
            o.OnRejected = (ctx, _) => new ValueTask(ErrorHandling.WriteAsync(ctx.HttpContext, 429, "Too many requests",
                "You can run code at most 10 times per minute.", null));
            o.AddPolicy(RunnerEndpoints.RateLimitPolicy, http => RateLimitPartition.GetFixedWindowLimiter(
                http.User.FindFirstValue("sub") ?? http.Connection.RemoteIpAddress?.ToString() ?? "anonymous",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
        });
        services.AddSignalR().AddJsonProtocol(o => o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
        services.AddSingleton<LiveNotifier>();
        services.AddScoped<Notifier>();
        services.Configure<EvidenceOptions>(config.GetSection("Evidence"));
        services.AddSingleton<EvidenceStore>();
        services.Configure<AttemptOptions>(config.GetSection("Attempts"));
        services.AddSingleton<AutoCloseService>();
        services.AddHostedService(sp => sp.GetRequiredService<AutoCloseService>());
        services.AddGrading(config);
        return services;
    }

    public static WebApplication UseSecucodeApi(this WebApplication app)
    {
        app.UseExceptionHandler();
        app.UseStatusCodePages();
        app.UseApiErrors();
        app.UseWebApp();
        app.UseCors();
        app.UseAuthentication();
        app.UseAuthorization();
        app.Use(async (ctx, next) =>
        {
            ctx.RequestServices.GetRequiredService<Caller>().Principal = ctx.User;
            await next(ctx);
        });
        app.UseRateLimiter();
        if (!app.Environment.IsProduction())
        {
            app.UseSwagger();
            app.UseSwaggerUI();
        }
        app.MapSecucodeEndpoints();
        return app;
    }
}
