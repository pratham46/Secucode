namespace Secucode.Api.Features.Grading;

public static class GradingSetup
{
    public static void AddGrading(this IServiceCollection services, IConfiguration config)
    {
        services.Configure<GradingOptions>(config.GetSection("Grading"));
        services.AddSingleton<GradingService>();
        services.AddHostedService(sp => sp.GetRequiredService<GradingService>());
    }
}
