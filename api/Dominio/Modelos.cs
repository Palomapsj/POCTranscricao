using System.Text.Json;
using System.Text.Json.Serialization;

namespace Auditoria.Api.Dominio;

/// <summary>Status possíveis de um item, iguais aos do worker (worker/app/perguntas.py).</summary>
public static class StatusItem
{
    public const string NaoConforme = "nao_conforme";
    public const string Parcial = "parcial";
    public const string Conforme = "conforme";
    public const string NaoSeAplica = "nao_se_aplica";

    public static string Rotulo(string? s) => s switch
    {
        NaoConforme => "Não conforme",
        Parcial => "Parcial",
        Conforme => "Conforme",
        NaoSeAplica => "Não se aplica",
        _ => s ?? "-",
    };
}

public static class Perfis
{
    public const string Auditor = "auditor";
    public const string Revisor = "revisor";
    public const string Admin = "admin";
    public static readonly string[] Todos = [Auditor, Revisor, Admin];
}

public static class StatusAuditoria
{
    public const string EmCaptura = "em_captura";
    public const string EmRevisao = "em_revisao";
    public const string Concluida = "concluida";
}

/// <summary>Item do checklist, no formato de data/perguntas.json.</summary>
public sealed record Pergunta(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("secao")] string Secao,
    [property: JsonPropertyName("texto")] string Texto,
    [property: JsonPropertyName("pontos")] Dictionary<string, int> Pontos,
    [property: JsonPropertyName("nao_se_aplica")] bool? AceitaNaoSeAplica,
    [property: JsonPropertyName("criterio")] string? Criterio)
{
    /// <summary>Pontuação que marca um item como crítico (no checklist Accor: 7.4, 9.7, 12.1, 15.3, 18.4).</summary>
    public const int PontosCritico = 400;

    public int Maximo => Pontos[StatusItem.Conforme];
    public bool Critico => Maximo >= PontosCritico;

    /// <summary>Mesma regra de opcoes_permitidas() do worker.</summary>
    public List<string> Opcoes()
    {
        var opcoes = new List<string> { StatusItem.NaoConforme };
        if (Pontos.ContainsKey(StatusItem.Parcial)) opcoes.Add(StatusItem.Parcial);
        opcoes.Add(StatusItem.Conforme);
        if (AceitaNaoSeAplica ?? true) opcoes.Add(StatusItem.NaoSeAplica);
        return opcoes;
    }
}

public sealed record Cliente(string Id, string Nome);

public sealed record Unidade(string Id, string ClienteId, string Nome, string? Cidade);

/// <summary>Checklist aplicável. Os itens ficam num arquivo JSON dentro de data/ (no formato de perguntas.json).</summary>
public sealed record ChecklistDef(string Id, string Nome, string? ClienteId, string Arquivo);

public sealed class Usuario
{
    public int Id { get; set; }
    public required string Nome { get; set; }
    public required string Email { get; set; }
    public required string Perfil { get; set; }
    public string? Crn { get; set; }
    public string SenhaHash { get; set; } = "";
    public bool Ativo { get; set; } = true;
    public DateTime CriadoEm { get; set; } = DateTime.UtcNow;
}

public sealed class AuditoriaRegistro
{
    public int Id { get; set; }
    public required string ClienteId { get; set; }
    public required string UnidadeId { get; set; }
    public required string ChecklistId { get; set; }
    public int AuditorId { get; set; }
    public required string AuditorNome { get; set; }
    public string? AuditorCrn { get; set; }
    public string Status { get; set; } = StatusAuditoria.EmCaptura;
    public DateTime CriadaEm { get; set; } = DateTime.UtcNow;
    public DateTime? ValidadaEm { get; set; }

    /// <summary>
    /// Valor gravado na coluna jobs.auditoria (texto). Tem um sufixo aleatório para não colidir com auditorias
    /// da CLI nem com jobs antigos no Postgres se o estado do mock for apagado e os ids recomeçarem.
    /// </summary>
    [JsonPropertyName("chaveJobs")] public string ChaveJobs { get; set; } = "";
}

/// <summary>Resultado do classificador para o item (campo resultado.item do JSONB do worker).</summary>
public sealed record ItemResultado(
    string? PerguntaId,
    string? Status,
    string? Comentario,
    string? Evidencia,
    double? Confianca,
    bool Revisar,
    List<string> MotivosRevisao,
    int? Pontos)
{
    /// <summary>O worker usa esse motivo quando a IA escolhe uma opção que o item não tem.</summary>
    [JsonIgnore] public bool StatusInvalido => MotivosRevisao.Any(m => m.Contains("não é permitido"));
}

public sealed record ResultadoJob(ItemResultado? Item, bool PerguntaInformada, JsonElement? Metricas);

/// <summary>Um áudio enviado = um job da fila (mesmas colunas da tabela jobs).</summary>
public sealed record Job(
    long Id,
    string AudioPath,
    string? Auditoria,
    string? PerguntaId,
    string Classificador,
    string Status,
    string? Transcricao,
    ResultadoJob? Resultado,
    string? Erro,
    decimal? DuracaoSeg,
    DateTime CriadoEm,
    DateTime AtualizadoEm)
{
    public const string Pendente = "pendente";
    public const string Processando = "processando";
    public const string Concluido = "concluido";
    public const string ComErro = "erro";

    public bool EmAndamento => Status is Pendente or Processando;

    /// <summary>Item a que o job se refere: o identificado pela IA, ou o informado no envio.</summary>
    public string? ItemEfetivo => Resultado?.Item?.PerguntaId ?? PerguntaId;
}
