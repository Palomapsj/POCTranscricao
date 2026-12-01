using System.Text.Json;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;
using Npgsql;

namespace Auditoria.Api.Ia;

/// <summary>
/// Integração real com o worker Python: salva o áudio em data/audios e insere na tabela jobs
/// (a mesma fila que a CLI usa). O worker transcreve, classifica e grava o resultado no próprio job.
/// </summary>
public sealed class WorkerJobsService(NpgsqlDataSource db, Caminhos caminhos) : IJobsService
{
    private const string Colunas =
        "id, audio_path, auditoria, pergunta_id, classificador, status, transcricao, resultado::text, erro, " +
        "duracao_seg, criado_em, atualizado_em";

    public string Modo => "worker";

    public async Task<Job> CriarAsync(NovoAudio audio)
    {
        var caminho = ArquivosAudio.NovoCaminho(audio.Auditoria, audio.PerguntaId, audio.Extensao);
        await ArquivosAudio.SalvarAsync(audio.Arquivo, caminhos.AudiosWorker, caminho);
        await using var cmd = db.CreateCommand(
            $"INSERT INTO jobs (audio_path, classificador, auditoria, pergunta_id) VALUES ($1, $2, $3, $4) RETURNING {Colunas}");
        cmd.Parameters.AddWithValue(caminho);
        cmd.Parameters.AddWithValue(audio.Classificador);
        cmd.Parameters.AddWithValue(audio.Auditoria.ChaveJobs);
        cmd.Parameters.AddWithValue((object?)audio.PerguntaId ?? DBNull.Value);
        return (await LerAsync(cmd)).Single();
    }

    public async Task<Job?> BuscarAsync(long id)
    {
        await using var cmd = db.CreateCommand($"SELECT {Colunas} FROM jobs WHERE id = $1");
        cmd.Parameters.AddWithValue(id);
        return (await LerAsync(cmd)).FirstOrDefault();
    }

    public async Task<List<Job>> DaAuditoriaAsync(AuditoriaRegistro auditoria)
    {
        await using var cmd = db.CreateCommand($"SELECT {Colunas} FROM jobs WHERE auditoria = $1 ORDER BY id");
        cmd.Parameters.AddWithValue(auditoria.ChaveJobs);
        return await LerAsync(cmd);
    }

    public async Task<Dictionary<int, List<Job>>> PorAuditoriaAsync(IReadOnlyList<AuditoriaRegistro> auditorias)
    {
        await using var cmd = db.CreateCommand($"SELECT {Colunas} FROM jobs WHERE auditoria = ANY($1) ORDER BY id");
        cmd.Parameters.AddWithValue(auditorias.Select(a => a.ChaveJobs).ToArray());
        var jobs = await LerAsync(cmd);
        return auditorias.ToDictionary(a => a.Id, a => jobs.Where(j => j.Auditoria == a.ChaveJobs).ToList());
    }

    public string? CaminhoAudio(Job job) => ArquivosAudio.Resolver(caminhos.AudiosWorker, job.AudioPath);

    private static async Task<List<Job>> LerAsync(NpgsqlCommand cmd)
    {
        var jobs = new List<Job>();
        await using var r = await cmd.ExecuteReaderAsync();
        while (await r.ReadAsync())
        {
            jobs.Add(new Job(
                r.GetInt64(0), r.GetString(1), Texto(r, 2), Texto(r, 3), r.GetString(4), r.GetString(5), Texto(r, 6),
                LerResultado(Texto(r, 7)), Texto(r, 8), r.IsDBNull(9) ? null : r.GetDecimal(9),
                r.GetDateTime(10), r.GetDateTime(11)));
        }
        return jobs;
    }

    private static string? Texto(NpgsqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    /// <summary>Converte o JSONB do worker (snake_case) para o modelo da API.</summary>
    private static ResultadoJob? LerResultado(string? json)
    {
        if (json is null) return null;
        using var doc = JsonDocument.Parse(json);
        var raiz = doc.RootElement;
        ItemResultado? item = null;
        if (raiz.TryGetProperty("item", out var it) && it.ValueKind == JsonValueKind.Object)
        {
            item = new ItemResultado(
                Str(it, "pergunta_id"), Str(it, "status"), Str(it, "comentario"), Str(it, "evidencia"),
                it.TryGetProperty("confianca", out var c) && c.ValueKind == JsonValueKind.Number ? c.GetDouble() : null,
                it.TryGetProperty("revisar", out var rv) && rv.ValueKind == JsonValueKind.True,
                it.TryGetProperty("motivos_revisao", out var m) && m.ValueKind == JsonValueKind.Array
                    ? m.EnumerateArray().Select(x => x.GetString() ?? "").ToList()
                    : [],
                it.TryGetProperty("pontos", out var p) && p.ValueKind == JsonValueKind.Number ? p.GetInt32() : null);
        }
        var informada = raiz.TryGetProperty("pergunta_informada", out var pi) && pi.ValueKind == JsonValueKind.True;
        JsonElement? metricas = raiz.TryGetProperty("metricas", out var met) ? met.Clone() : null;
        return new ResultadoJob(item, informada, metricas);
    }

    private static string? Str(JsonElement e, string nome) =>
        e.TryGetProperty(nome, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
