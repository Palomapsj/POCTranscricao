using System.Collections.Concurrent;
using System.Text.Json;
using Auditoria.Api.Dominio;

namespace Auditoria.Api.Dados;

/// <summary>
/// Lê os itens dos checklists (arquivos JSON em data/, no formato de perguntas.json).
/// Recarrega o arquivo quando ele muda, então dá para editar o questionário sem reiniciar a API.
/// </summary>
public sealed class LeitorChecklists(Caminhos caminhos)
{
    private readonly ConcurrentDictionary<string, (DateTime LidoEm, IReadOnlyList<Pergunta> Itens)> _cache = new();

    public IReadOnlyList<Pergunta> Ler(string arquivo)
    {
        var caminho = Path.Combine(caminhos.DataDir, arquivo);
        var modificado = File.GetLastWriteTimeUtc(caminho);
        if (_cache.TryGetValue(arquivo, out var c) && c.LidoEm == modificado) return c.Itens;

        var itens = JsonSerializer.Deserialize<List<Pergunta>>(File.ReadAllText(caminho))
                    ?? throw new InvalidOperationException($"{arquivo} está vazio");
        var repetidos = itens.GroupBy(p => p.Id).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
        if (repetidos.Count > 0) throw new InvalidOperationException($"{arquivo} tem ids repetidos: {string.Join(", ", repetidos)}");
        var semConforme = itens.FirstOrDefault(p => !p.Pontos.ContainsKey(StatusItem.Conforme));
        if (semConforme is not null) throw new InvalidOperationException($"Item {semConforme.Id} sem pontos de 'conforme'");

        _cache[arquivo] = (modificado, itens);
        return itens;
    }
}

/// <summary>Pastas usadas pela API, resolvidas a partir da configuração.</summary>
public sealed class Caminhos(string dataDir, string? mockDir = null)
{
    public string DataDir { get; } = Path.GetFullPath(dataDir);

    /// <summary>Mesma pasta que o worker lê (data/audios). Usada no modo "worker".</summary>
    public string AudiosWorker => Path.Combine(DataDir, "audios");

    /// <summary>Estado e áudios do modo mock. Fica fora do git (data/mock/).</summary>
    public string MockDir { get; } = Path.GetFullPath(mockDir ?? Path.Combine(dataDir, "mock"));
}
