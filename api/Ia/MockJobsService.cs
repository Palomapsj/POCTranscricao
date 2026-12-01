using System.Text.Json;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;

namespace Auditoria.Api.Ia;

/// <summary>
/// Simula o worker: o job fica "pendente" ~1 s, "processando" mais 2 a 5 s e termina com um resultado
/// fictício (status sorteado entre as opções do item, comentário e confiança). Nada é transcrito de verdade.
/// </summary>
public sealed class MockJobsService : IJobsService
{
    private readonly MockStore _store;
    private readonly ICadastrosRepo _cadastros;
    private readonly Caminhos _caminhos;
    private readonly ILogger<MockJobsService> _log;

    public MockJobsService(MockStore store, ICadastrosRepo cadastros, Caminhos caminhos, ILogger<MockJobsService> log)
    {
        _store = store;
        _cadastros = cadastros;
        _caminhos = caminhos;
        _log = log;
        // Jobs que estavam "em andamento" quando a API parou: termina agora.
        foreach (var j in store.Ler(e => e.Jobs.Where(j => j.EmAndamento).ToList()))
            Concluir(j.Id);
    }

    public string Modo => "mock";
    private string PastaAudios => Path.Combine(_caminhos.MockDir, "audios");

    public async Task<Job> CriarAsync(NovoAudio audio)
    {
        var caminho = ArquivosAudio.NovoCaminho(audio.Auditoria, audio.PerguntaId, audio.Extensao);
        await ArquivosAudio.SalvarAsync(audio.Arquivo, PastaAudios, caminho);
        var agora = DateTime.UtcNow;
        var job = _store.Alterar(e =>
        {
            // Classificador "mock" para deixar claro, na tela, que o resultado é simulado.
            var j = new Job(e.ProximoJob++, caminho, audio.Auditoria.ChaveJobs, audio.PerguntaId, "mock",
                Job.Pendente, null, null, null, null, agora, agora);
            e.Jobs.Add(j);
            return j;
        });

        _ = Task.Run(async () =>
        {
            try
            {
                await Task.Delay(1000);
                Atualizar(job.Id, j => j with { Status = Job.Processando, AtualizadoEm = DateTime.UtcNow });
                await Task.Delay(Random.Shared.Next(2000, 5000));
                Concluir(job.Id);
            }
            catch (Exception ex)
            {
                _log.LogError(ex, "Falha ao simular o job {Id}", job.Id);
                Atualizar(job.Id, j => j with { Status = Job.ComErro, Erro = ex.Message, AtualizadoEm = DateTime.UtcNow });
            }
        });
        return job;
    }

    public Task<Job?> BuscarAsync(long id) => Task.FromResult(_store.Ler(e => e.Jobs.FirstOrDefault(j => j.Id == id)));

    public Task<List<Job>> DaAuditoriaAsync(AuditoriaRegistro auditoria) =>
        Task.FromResult(_store.Ler(e => e.Jobs.Where(j => j.Auditoria == auditoria.ChaveJobs).OrderBy(j => j.Id).ToList()));

    public Task<Dictionary<int, List<Job>>> PorAuditoriaAsync(IReadOnlyList<AuditoriaRegistro> auditorias) =>
        Task.FromResult(_store.Ler(e => auditorias.ToDictionary(
            a => a.Id, a => e.Jobs.Where(j => j.Auditoria == a.ChaveJobs).OrderBy(j => j.Id).ToList())));

    public string? CaminhoAudio(Job job) => ArquivosAudio.Resolver(PastaAudios, job.AudioPath);

    private void Atualizar(long id, Func<Job, Job> f) => _store.Alterar(e =>
    {
        var i = e.Jobs.FindIndex(j => j.Id == id);
        if (i >= 0) e.Jobs[i] = f(e.Jobs[i]);
        return true;
    });

    private void Concluir(long id)
    {
        var job = _store.Ler(e => e.Jobs.FirstOrDefault(j => j.Id == id));
        if (job is null) return;
        var auditoria = _store.Ler(e => e.Auditorias.FirstOrDefault(a => a.ChaveJobs == job.Auditoria));
        if (auditoria is null) return;
        var itens = _cadastros.Itens(auditoria.ChecklistId);
        var rnd = Random.Shared;

        // Sem item informado: "identifica" um item ainda não respondido (ou nenhum, em 1 de cada 10 vezes).
        var respondidos = _store.Ler(e => e.Jobs.Where(j => j.Auditoria == job.Auditoria).Select(j => j.ItemEfetivo).ToHashSet());
        var livres = itens.Where(p => !respondidos.Contains(p.Id)).ToList();
        if (livres.Count == 0) livres = itens.ToList();
        var pergunta = job.PerguntaId is not null
            ? itens.First(p => p.Id == job.PerguntaId)
            : rnd.Next(10) == 0 ? null
            : livres[rnd.Next(livres.Count)];

        var kb = new FileInfo(Path.Combine(PastaAudios, job.AudioPath)).Length / 1024;
        var transcricao = $"[modo mock] Áudio de {kb} KB recebido. Nenhuma transcrição real foi feita: troque Ia:Modo para \"worker\" para usar o Whisper.";
        ItemResultado item;
        if (pergunta is null)
        {
            item = new ItemResultado(null, null, "Simulação: o áudio não corresponde a nenhum item do checklist.", null,
                0.4, true, ["áudio não corresponde a nenhum item do questionário"], null);
        }
        else
        {
            var status = Sortear(pergunta.Opcoes(), rnd);
            var confianca = Math.Round(0.5 + rnd.NextDouble() * 0.49, 2);
            var revisar = confianca < 0.6;
            item = new ItemResultado(
                pergunta.Id, status,
                $"Simulação: item avaliado como {StatusItem.Rotulo(status)}. Este comentário é fictício.",
                "[trecho simulado da fala do auditor]",
                confianca, revisar, revisar ? [$"confiança baixa ({confianca:0.00})"] : [],
                status == StatusItem.NaoSeAplica ? null : pergunta.Pontos[status]);
        }

        var metricas = JsonSerializer.SerializeToElement(new Dictionary<string, object>
        {
            ["modelo"] = "mock", ["segundos_transcricao"] = 0, ["segundos_classificacao"] = 0, ["custo_usd"] = 0,
        });
        var duracao = (decimal)Math.Round((DateTime.UtcNow - job.CriadoEm).TotalSeconds, 2);
        Atualizar(id, j => j with
        {
            Status = Job.Concluido,
            Transcricao = transcricao,
            Resultado = new ResultadoJob(item, job.PerguntaId is not null, metricas),
            DuracaoSeg = duracao,
            AtualizadoEm = DateTime.UtcNow,
        });
    }

    /// <summary>Distribuição parecida com uma auditoria real: maioria conforme.</summary>
    private static string Sortear(List<string> opcoes, Random rnd)
    {
        var pesos = new Dictionary<string, int>
        {
            [StatusItem.Conforme] = 60, [StatusItem.Parcial] = 15, [StatusItem.NaoConforme] = 18, [StatusItem.NaoSeAplica] = 7,
        };
        var sorteio = rnd.Next(opcoes.Sum(o => pesos[o]));
        foreach (var o in opcoes)
        {
            sorteio -= pesos[o];
            if (sorteio < 0) return o;
        }
        return opcoes[^1];
    }
}
