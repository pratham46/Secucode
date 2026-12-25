using Docker.DotNet;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Secucode.Api.Features.Runner;
using Secucode.Contracts;

namespace Secucode.Api.Tests;

// A stand-in for Docker's API. Docker answers 200 to a download that fails half-way and puts the error in the body.
public sealed class ImagePullTests
{
    private const string Failed = """{"status":"Pulling from library/python"}""" + "\r\n" + """{"errorDetail":{"message":"registry went away"},"error":"registry went away"}""" + "\r\n";

    private static async Task<(Exception Error, int Pulls)> RunAsync(int failures)
    {
        var builder = WebApplication.CreateBuilder();
        builder.Logging.ClearProviders();
        await using var docker = builder.Build();
        docker.Urls.Add("http://127.0.0.1:0");
        var pulls = 0;
        docker.MapGet("/images/json", () => Results.Text("[]", "application/json"));
        docker.MapPost("/images/create", () => Results.Text(Interlocked.Increment(ref pulls) <= failures ? Failed : """{"status":"Downloaded"}""", "application/json"));
        docker.MapPost("/containers/create", () => Results.Text("""{"message":"got as far as the container"}""", "application/json", statusCode: 409));
        await docker.StartAsync();
        using var runner = new DockerCodeRunner(Options.Create(new RunnerOptions { Mode = "Docker", DockerEndpoint = docker.Urls.First().Replace("http", "tcp") }));
        var error = await Assert.ThrowsAnyAsync<DockerApiException>(() => runner.RunAsync(new RunRequest("Python", "print(1)", null), CancellationToken.None));
        return (error, pulls);
    }

    [Fact]
    public async Task A_download_that_fails_once_is_tried_again()
    {
        var (error, pulls) = await RunAsync(failures: 1);
        Assert.Contains("got as far as the container", error.Message);
        Assert.Equal(2, pulls);
    }

    [Fact]
    public async Task A_download_that_keeps_failing_says_why()
    {
        var (error, pulls) = await RunAsync(failures: 99);
        Assert.Contains("registry went away", error.Message);
        Assert.Equal(3, pulls);
    }
}
