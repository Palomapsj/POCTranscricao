namespace Auditoria.Api.Dominio;

public sealed class Totais
{
    public string? Secao { get; init; }
    public int Obtidos { get; set; }
    public int Possiveis { get; set; }
    public int Avaliados { get; set; }
    public int NaoSeAplica { get; set; }
    public int NaoAvaliados { get; set; }
    public int Maximo { get; set; }
    public int Itens { get; set; }
    public double? Percentual => Possiveis > 0 ? Math.Round(100.0 * Obtidos / Possiveis, 1) : null;
}

/// <summary>
/// Situação de um item na auditoria. <c>UltimoJob</c> é o último áudio enviado para o item (pode estar
/// processando ou com erro); <c>Status</c>/<c>Pontos</c> vêm da resposta que conta na nota.
/// </summary>
public sealed record SituacaoItem(
    string PerguntaId,
    Job UltimoJob,
    long? JobResposta,
    string? Status,
    int? Pontos,
    bool Revisar,
    int Tentativas);

public sealed record ItemRevisar(long JobId, string? PerguntaId, List<string> Motivos);

public sealed record Relatorio(
    Totais Total,
    List<Totais> Secoes,
    int Audios,
    int Pendentes,
    int Erros,
    List<ItemRevisar> Revisar);

public sealed record Consolidado(Dictionary<string, SituacaoItem> Itens, Relatorio Relatorio, List<Job> SemItem);

/// <summary>
/// Regras da nota, iguais às de worker/app/pontuacao.py e do comando `enqueue relatorio`:
/// "Não se aplica" e itens não avaliados ficam fora do total possível; vale o último áudio de cada item;
/// status não permitido para o item não conta.
/// </summary>
public static class Pontuacao
{
    public static Consolidado Consolidar(IReadOnlyList<Pergunta> perguntas, IReadOnlyList<Job> jobs)
    {
        var respostas = new Dictionary<string, (Job Job, ItemResultado Item)>();
        var ultimo = new Dictionary<string, Job>();
        var tentativas = new Dictionary<string, int>();
        var revisar = new List<ItemRevisar>();
        var semItem = new List<Job>();

        foreach (var j in jobs.OrderBy(j => j.Id))
        {
            if (j.ItemEfetivo is { } pid)
            {
                ultimo[pid] = j;
                tentativas[pid] = tentativas.GetValueOrDefault(pid) + 1;
            }
            else
            {
                semItem.Add(j); // IA ainda identificando, ou áudio que não corresponde a nenhum item
            }
            var it = j.Resultado?.Item;
            if (j.Status != Job.Concluido || it is null) continue;
            if (it.Revisar) revisar.Add(new ItemRevisar(j.Id, it.PerguntaId, it.MotivosRevisao));
            if (it.PerguntaId is { } id && it.Status is not null && !it.StatusInvalido)
                respostas[id] = (j, it);
        }

        var total = new Totais();
        var secoes = new Dictionary<string, Totais>();
        foreach (var p in perguntas)
        {
            if (!secoes.TryGetValue(p.Secao, out var s)) secoes[p.Secao] = s = new Totais { Secao = p.Secao };
            foreach (var alvo in new[] { s, total })
            {
                alvo.Maximo += p.Maximo;
                alvo.Itens++;
            }
            if (!respostas.TryGetValue(p.Id, out var r))
            {
                s.NaoAvaliados++;
                total.NaoAvaliados++;
                continue;
            }
            var na = r.Item.Status == StatusItem.NaoSeAplica;
            var obtidos = na ? 0 : p.Pontos.GetValueOrDefault(r.Item.Status!, 0);
            var possiveis = na ? 0 : p.Maximo;
            foreach (var alvo in new[] { s, total })
            {
                alvo.Obtidos += obtidos;
                alvo.Possiveis += possiveis;
                alvo.Avaliados++;
                if (na) alvo.NaoSeAplica++;
            }
        }

        var itens = new Dictionary<string, SituacaoItem>();
        foreach (var (pid, job) in ultimo)
        {
            respostas.TryGetValue(pid, out var r);
            itens[pid] = new SituacaoItem(
                pid, job, r.Job?.Id, r.Item?.Status, r.Item?.Pontos,
                Revisar: job.Resultado?.Item?.Revisar ?? false,
                Tentativas: tentativas[pid]);
        }

        // Diferente da CLI, só lista o que ainda vale: um item regravado deixa de pedir revisão pelo áudio antigo.
        revisar.RemoveAll(r => r.PerguntaId is { } pid && ultimo[pid].Id != r.JobId);

        var relatorio = new Relatorio(
            total, secoes.Values.ToList(), jobs.Count,
            jobs.Count(j => j.EmAndamento), jobs.Count(j => j.Status == Job.ComErro), revisar);
        return new Consolidado(itens, relatorio, semItem);
    }
}
