using Auditoria.Api.Auth;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;
using Auditoria.Api.Ia;

namespace Auditoria.Api.Endpoints;

public sealed record Ref(string Id, string Nome);
public sealed record AuditorRef(int Id, string Nome, string? Crn);

public sealed record AuditoriaResumo(
    int Id, Ref Cliente, Ref Unidade, Ref Checklist, AuditorRef Auditor, string Status,
    DateTime CriadaEm, DateTime? ValidadaEm,
    int TotalItens, int Respondidos, int Processando, int Revisar, int Erros,
    double? Nota, int Obtidos, int Possiveis);

public sealed record Indicadores(int Auditorias, int EmCaptura, int ComItensEmAberto, double? NotaMedia);
public sealed record ListaAuditorias(Indicadores Indicadores, List<AuditoriaResumo> Auditorias);

public sealed record AuditoriaDetalhe(
    AuditoriaResumo Auditoria,
    Dictionary<string, SituacaoItem> Itens,
    List<Job> SemItem,
    List<Job> Jobs,
    Relatorio Relatorio);

public sealed record NovaAuditoriaRequest(string UnidadeId, string ChecklistId);

public sealed record ItemChecklistDto(
    string Id, string Secao, string Texto, Dictionary<string, int> Pontos, List<string> Opcoes,
    int Maximo, bool Critico, string? Criterio);

public sealed record ChecklistDto(string Id, string Nome, string? ClienteId, int TotalItens, int PontosMaximos);

public static class AuditoriasEndpoints
{
    private static readonly string[] Classificadores = ["claude", "ollama"];

    public static void Mapear(WebApplication app)
    {
        var api = app.MapGroup("/api").RequireAuthorization();

        api.MapGet("/config", (IJobsService jobs, IConfiguration cfg) => new
        {
            iaModo = jobs.Modo,
            classificadorPadrao = cfg["Ia:ClassificadorPadrao"] ?? "ollama",
            classificadores = Classificadores,
        });

        // ---- cadastros (leitura) ----
        api.MapGet("/clientes", (ICadastrosRepo c) => c.Clientes());
        api.MapGet("/clientes/{id}/unidades", (string id, ICadastrosRepo c) => c.Unidades(id));
        api.MapGet("/checklists", (string? clienteId, ICadastrosRepo c) =>
            c.Checklists(clienteId).Select(ch => ParaDto(ch, c.Itens(ch.Id))));
        api.MapGet("/checklists/{id}/itens", (string id, ICadastrosRepo c) =>
            c.Checklist(id) is null
                ? Results.NotFound(new { erro = "Checklist não encontrado." })
                : Results.Ok(c.Itens(id).Select(p => new ItemChecklistDto(
                    p.Id, p.Secao, p.Texto, p.Pontos, p.Opcoes(), p.Maximo, p.Critico, p.Criterio))));

        // ---- auditorias ----
        api.MapGet("/auditorias", async (string? status, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo,
            ICadastrosRepo cad, IJobsService jobs) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            var visiveis = repo.Listar().Where(a => PodeVer(eu, a)).OrderByDescending(a => a.CriadaEm).ToList();
            var jobsPor = await jobs.PorAuditoriaAsync(visiveis);
            var resumos = visiveis.Select(a => Resumir(a, cad, jobsPor[a.Id])).ToList();
            var notas = resumos.Where(r => r.Nota is not null).Select(r => r.Nota!.Value).ToList();
            var indicadores = new Indicadores(
                resumos.Count,
                resumos.Count(r => r.Status == StatusAuditoria.EmCaptura || r.Processando > 0),
                resumos.Count(r => r.Respondidos < r.TotalItens),
                notas.Count > 0 ? Math.Round(notas.Average(), 1) : null);
            if (!string.IsNullOrEmpty(status)) resumos = resumos.Where(r => r.Status == status).ToList();
            return Results.Ok(new ListaAuditorias(indicadores, resumos));
        });

        api.MapPost("/auditorias", (NovaAuditoriaRequest req, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo,
            ICadastrosRepo cad) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            if (eu.Perfil == Perfis.Revisor) return Proibido("O perfil revisor não cria auditorias.");
            var unidade = cad.Unidade(req.UnidadeId ?? "");
            if (unidade is null) return Results.BadRequest(new { erro = "Unidade não encontrada." });
            var checklist = cad.Checklists(unidade.ClienteId).FirstOrDefault(c => c.Id == req.ChecklistId);
            if (checklist is null) return Results.BadRequest(new { erro = "Checklist não disponível para o cliente desta unidade." });

            var a = repo.Criar(new AuditoriaRegistro
            {
                ClienteId = unidade.ClienteId, UnidadeId = unidade.Id, ChecklistId = checklist.Id,
                AuditorId = eu.Id, AuditorNome = eu.Nome, AuditorCrn = eu.Crn,
            });
            return Results.Created($"/api/auditorias/{a.Id}", Resumir(a, cad, []));
        });

        api.MapGet("/auditorias/{id:int}", async (int id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo,
            ICadastrosRepo cad, IJobsService jobs) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            if (repo.Buscar(id) is not { } a || !PodeVer(eu, a)) return NaoEncontrada();
            var lista = await jobs.DaAuditoriaAsync(a);
            var c = Pontuacao.Consolidar(cad.Itens(a.ChecklistId), lista);
            return Results.Ok(new AuditoriaDetalhe(Resumir(a, cad, lista, c), c.Itens, c.SemItem, lista, c.Relatorio));
        });

        api.MapPost("/auditorias/{id:int}/audios", async (int id, HttpRequest http, HttpContext ctx, IUsuariosRepo usuarios,
            IAuditoriasRepo repo, ICadastrosRepo cad, IJobsService jobs, IConfiguration cfg) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            if (repo.Buscar(id) is not { } a || !PodeVer(eu, a)) return NaoEncontrada();
            if (PodeEditar(eu, a) is { } motivo) return Proibido(motivo);
            if (!http.HasFormContentType) return Results.BadRequest(new { erro = "Envie o áudio como multipart/form-data." });

            var form = await http.ReadFormAsync();
            var arquivo = form.Files.GetFile("audio");
            if (arquivo is null || arquivo.Length == 0) return Results.BadRequest(new { erro = "Nenhum áudio recebido (campo 'audio')." });
            if (arquivo.Length > ArquivosAudio.TamanhoMaximo) return Results.BadRequest(new { erro = "Áudio maior que 25 MB." });
            if (ArquivosAudio.Extensao(arquivo) is not { } ext)
                return Results.BadRequest(new { erro = "Formato de áudio não suportado. Use webm, ogg, m4a, mp3, wav, flac ou aac." });

            var perguntaId = form["perguntaId"].ToString().Trim() is { Length: > 0 } pid ? pid : null;
            if (perguntaId is not null && cad.Itens(a.ChecklistId).All(p => p.Id != perguntaId))
                return Results.BadRequest(new { erro = $"O item {perguntaId} não existe neste checklist." });
            var classificador = form["classificador"].ToString().Trim() is { Length: > 0 } c ? c : cfg["Ia:ClassificadorPadrao"] ?? "ollama";
            if (!Classificadores.Contains(classificador))
                return Results.BadRequest(new { erro = "Classificador inválido. Use claude ou ollama." });

            var job = await jobs.CriarAsync(new NovoAudio(a, perguntaId, classificador, arquivo, ext));
            return Results.Created($"/api/jobs/{job.Id}", job);
        }).DisableAntiforgery();

        api.MapPost("/auditorias/{id:int}/validar", async (int id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo,
            ICadastrosRepo cad, IJobsService jobs) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            if (repo.Buscar(id) is not { } a || !PodeVer(eu, a)) return NaoEncontrada();
            if (PodeEditar(eu, a) is { } motivo) return Proibido(motivo);
            var lista = await jobs.DaAuditoriaAsync(a);
            if (lista.Any(j => j.EmAndamento))
                return Results.Conflict(new { erro = "Ainda há áudios processando. Aguarde terminarem para validar." });
            var c = Pontuacao.Consolidar(cad.Itens(a.ChecklistId), lista);
            if (c.Relatorio.Total.Avaliados == 0)
                return Results.BadRequest(new { erro = "Nenhum item foi respondido ainda." });

            a.Status = c.Relatorio.Revisar.Count > 0 ? StatusAuditoria.EmRevisao : StatusAuditoria.Concluida;
            a.ValidadaEm = DateTime.UtcNow;
            repo.Atualizar(a);
            return Results.Ok(Resumir(a, cad, lista, c));
        });

        api.MapDelete("/auditorias/{id:int}", (int id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo) =>
        {
            if (ctx.User.Carregar(usuarios) is not { } eu) return Results.Unauthorized();
            if (repo.Buscar(id) is not { } a || !PodeVer(eu, a)) return NaoEncontrada();
            if (PodeEditar(eu, a) is { } motivo) return Proibido(motivo);
            repo.Excluir(id);
            return Results.NoContent();
        });

        // ---- jobs ----
        api.MapGet("/jobs/{id:long}", async (long id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo, IJobsService jobs) =>
            await JobVisivel(id, ctx, usuarios, repo, jobs) is { } job ? Results.Ok(job) : Results.NotFound(new { erro = "Áudio não encontrado." }));

        api.MapGet("/jobs/{id:long}/audio", async (long id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo, IJobsService jobs) =>
        {
            if (await JobVisivel(id, ctx, usuarios, repo, jobs) is not { } job || jobs.CaminhoAudio(job) is not { } caminho)
                return Results.NotFound(new { erro = "Arquivo de áudio não encontrado." });
            var tipo = Path.GetExtension(caminho).ToLowerInvariant() switch
            {
                ".webm" => "audio/webm", ".ogg" or ".opus" => "audio/ogg", ".m4a" or ".mp4" => "audio/mp4",
                ".mp3" => "audio/mpeg", ".wav" => "audio/wav", ".flac" => "audio/flac", ".aac" => "audio/aac",
                _ => "application/octet-stream",
            };
            return Results.File(caminho, tipo, enableRangeProcessing: true);
        });
    }

    // ---- regras de acesso ----

    /// <summary>Auditor vê só as próprias auditorias; revisor e admin veem todas.</summary>
    private static bool PodeVer(Usuario eu, AuditoriaRegistro a) => eu.Perfil != Perfis.Auditor || a.AuditorId == eu.Id;

    /// <summary>Gravar, validar e excluir: só o auditor dono (ou admin) e só enquanto está em captura. Null = pode.</summary>
    private static string? PodeEditar(Usuario eu, AuditoriaRegistro a)
    {
        if (a.AuditorId != eu.Id && eu.Perfil != Perfis.Admin) return "Só o auditor responsável pode alterar esta auditoria.";
        if (a.Status != StatusAuditoria.EmCaptura) return "Esta auditoria já foi validada.";
        return null;
    }

    private static async Task<Job?> JobVisivel(long id, HttpContext ctx, IUsuariosRepo usuarios, IAuditoriasRepo repo, IJobsService jobs)
    {
        if (ctx.User.Carregar(usuarios) is not { } eu || await jobs.BuscarAsync(id) is not { } job) return null;
        var a = repo.Listar().FirstOrDefault(x => x.ChaveJobs == job.Auditoria);
        return a is not null && PodeVer(eu, a) ? job : null;
    }

    private static IResult NaoEncontrada() => Results.NotFound(new { erro = "Auditoria não encontrada." });
    private static IResult Proibido(string erro) => Results.Json(new { erro }, statusCode: StatusCodes.Status403Forbidden);

    private static ChecklistDto ParaDto(ChecklistDef c, IReadOnlyList<Pergunta> itens) =>
        new(c.Id, c.Nome, c.ClienteId, itens.Count, itens.Sum(p => p.Maximo));

    private static AuditoriaResumo Resumir(AuditoriaRegistro a, ICadastrosRepo cad, List<Job> jobs, Consolidado? c = null)
    {
        var itens = cad.Itens(a.ChecklistId);
        c ??= Pontuacao.Consolidar(itens, jobs);
        var t = c.Relatorio.Total;
        return new AuditoriaResumo(
            a.Id,
            new Ref(a.ClienteId, cad.Cliente(a.ClienteId)?.Nome ?? a.ClienteId),
            new Ref(a.UnidadeId, cad.Unidade(a.UnidadeId)?.Nome ?? a.UnidadeId),
            new Ref(a.ChecklistId, cad.Checklist(a.ChecklistId)?.Nome ?? a.ChecklistId),
            new AuditorRef(a.AuditorId, a.AuditorNome, a.AuditorCrn),
            a.Status, a.CriadaEm, a.ValidadaEm,
            itens.Count, t.Avaliados, c.Relatorio.Pendentes, c.Relatorio.Revisar.Count, c.Relatorio.Erros,
            t.Percentual, t.Obtidos, t.Possiveis);
    }
}
