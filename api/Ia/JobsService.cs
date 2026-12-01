using Auditoria.Api.Dominio;

namespace Auditoria.Api.Ia;

/// <summary>Áudio recebido do front, já validado.</summary>
public sealed record NovoAudio(AuditoriaRegistro Auditoria, string? PerguntaId, string Classificador, IFormFile Arquivo, string Extensao);

/// <summary>
/// Fila de processamento dos áudios. Duas implementações, escolhidas por "Ia:Modo":
/// <list type="bullet">
/// <item><c>mock</c>: guarda o áudio e devolve um resultado fictício depois de alguns segundos (sem Docker).</item>
/// <item><c>worker</c>: salva em data/audios e insere na tabela jobs do Postgres; o worker Python processa de verdade.</item>
/// </list>
/// </summary>
public interface IJobsService
{
    string Modo { get; }
    Task<Job> CriarAsync(NovoAudio audio);
    Task<Job?> BuscarAsync(long id);
    Task<List<Job>> DaAuditoriaAsync(AuditoriaRegistro auditoria);
    Task<Dictionary<int, List<Job>>> PorAuditoriaAsync(IReadOnlyList<AuditoriaRegistro> auditorias);
    /// <summary>Caminho absoluto do arquivo de áudio do job (ou null se não existir).</summary>
    string? CaminhoAudio(Job job);
}

public static class ArquivosAudio
{
    /// <summary>Formatos que o worker aceita (worker/app/enqueue.py), mais mp4 (gravação do Safari).</summary>
    public static readonly HashSet<string> Extensoes = [".wav", ".mp3", ".m4a", ".mp4", ".ogg", ".opus", ".webm", ".flac", ".aac"];

    public const long TamanhoMaximo = 25 * 1024 * 1024;

    /// <summary>Extensão pelo nome do arquivo; se não houver, pelo content-type (MediaRecorder manda "audio/webm;codecs=opus").</summary>
    public static string? Extensao(IFormFile arquivo)
    {
        var ext = Path.GetExtension(arquivo.FileName).ToLowerInvariant();
        if (Extensoes.Contains(ext)) return ext;
        var tipo = (arquivo.ContentType ?? "").Split(';')[0].Trim().ToLowerInvariant();
        return tipo switch
        {
            "audio/webm" or "video/webm" => ".webm",
            "audio/ogg" => ".ogg",
            "audio/mp4" or "video/mp4" or "audio/x-m4a" => ".m4a",
            "audio/mpeg" => ".mp3",
            "audio/wav" or "audio/x-wav" or "audio/wave" => ".wav",
            "audio/flac" => ".flac",
            "audio/aac" => ".aac",
            _ => null,
        };
    }

    /// <summary>Caminho relativo (à pasta de áudios) para um novo arquivo: web/aud-12/20261127-153000_7.4_ab12cd.webm</summary>
    public static string NovoCaminho(AuditoriaRegistro auditoria, string? perguntaId, string extensao) =>
        $"web/aud-{auditoria.Id}/{DateTime.UtcNow:yyyyMMdd-HHmmss}_{perguntaId ?? "auto"}_{Guid.NewGuid().ToString("N")[..6]}{extensao}";

    public static async Task SalvarAsync(IFormFile arquivo, string pastaBase, string caminhoRelativo)
    {
        var destino = Path.Combine(pastaBase, caminhoRelativo);
        Directory.CreateDirectory(Path.GetDirectoryName(destino)!);
        await using var fs = File.Create(destino);
        await arquivo.CopyToAsync(fs);
    }

    /// <summary>Resolve o caminho relativo garantindo que fica dentro da pasta base.</summary>
    public static string? Resolver(string pastaBase, string caminhoRelativo)
    {
        var baseFull = Path.GetFullPath(pastaBase) + Path.DirectorySeparatorChar;
        var full = Path.GetFullPath(Path.Combine(pastaBase, caminhoRelativo));
        return full.StartsWith(baseFull, StringComparison.OrdinalIgnoreCase) && File.Exists(full) ? full : null;
    }
}
