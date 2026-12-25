using Secucode.Contracts;

namespace Secucode.Api.Features.Runner;

// All code runs share these places, whoever asks. A lab pressing "Check samples" at once waits its turn
// instead of starting hundreds of containers. The time limits start when a run gets its place.
public sealed class QueuedCodeRunner(ICodeRunner inner, int places) : ICodeRunner
{
    private readonly SemaphoreSlim _places = new(places);

    public async Task<RunResult> RunAsync(RunRequest request, CancellationToken ct)
    {
        await _places.WaitAsync(ct);
        try
        {
            return await inner.RunAsync(request, ct);
        }
        finally
        {
            _places.Release();
        }
    }
}
