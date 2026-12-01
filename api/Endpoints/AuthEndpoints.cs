using System.Net.Mail;
using Auditoria.Api.Auth;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;
using Microsoft.AspNetCore.Identity;

namespace Auditoria.Api.Endpoints;

public sealed record LoginRequest(string Email, string Senha);
public sealed record LoginResponse(string Token, DateTime ExpiraEm, UsuarioDto Usuario);
public sealed record NovoUsuarioRequest(string Nome, string Email, string Perfil, string? Crn, string Senha);
public sealed record AtualizarUsuarioRequest(string Nome, string Perfil, string? Crn, bool Ativo, string? Senha);

public static class AuthEndpoints
{
    private const int SenhaMinima = 8;

    public static void Mapear(WebApplication app)
    {
        var auth = app.MapGroup("/api/auth");

        auth.MapPost("/login", (LoginRequest req, IUsuariosRepo repo, IPasswordHasher<Usuario> hasher, TokenService tokens) =>
        {
            var u = repo.PorEmail(req.Email?.Trim() ?? "");
            // Mesma mensagem para e-mail inexistente e senha errada: não revela quais e-mails existem.
            if (u is null || !u.Ativo || hasher.VerifyHashedPassword(u, u.SenhaHash, req.Senha ?? "") == PasswordVerificationResult.Failed)
                return Results.Json(new { erro = "E-mail ou senha inválidos." }, statusCode: StatusCodes.Status401Unauthorized);
            var (token, expira) = tokens.Emitir(u);
            return Results.Ok(new LoginResponse(token, expira, UsuarioDto.De(u)));
        });

        auth.MapGet("/me", (HttpContext ctx, IUsuariosRepo repo) =>
            ctx.User.Carregar(repo) is { } u ? Results.Ok(UsuarioDto.De(u)) : Results.Unauthorized())
            .RequireAuthorization();

        var usuarios = app.MapGroup("/api/usuarios").RequireAuthorization(p => p.RequireRole(Perfis.Admin));

        usuarios.MapGet("/", (IUsuariosRepo repo) =>
            repo.Listar().OrderBy(u => u.Nome).Select(UsuarioDto.De));

        usuarios.MapPost("/", (NovoUsuarioRequest req, IUsuariosRepo repo, IPasswordHasher<Usuario> hasher) =>
        {
            var erro = Validar(req.Nome, req.Perfil, req.Senha, senhaObrigatoria: true)
                       ?? (EmailValido(req.Email) ? null : "Informe um e-mail válido.")
                       ?? (repo.PorEmail(req.Email.Trim()) is null ? null : "Já existe um usuário com esse e-mail.");
            if (erro is not null) return Results.BadRequest(new { erro });
            var u = new Usuario
            {
                Nome = req.Nome.Trim(), Email = req.Email.Trim().ToLowerInvariant(), Perfil = req.Perfil,
                Crn = string.IsNullOrWhiteSpace(req.Crn) ? null : req.Crn.Trim(),
            };
            u.SenhaHash = hasher.HashPassword(u, req.Senha);
            repo.Criar(u);
            return Results.Created($"/api/usuarios/{u.Id}", UsuarioDto.De(u));
        });

        usuarios.MapPut("/{id:int}", (int id, AtualizarUsuarioRequest req, HttpContext ctx, IUsuariosRepo repo, IPasswordHasher<Usuario> hasher) =>
        {
            var u = repo.PorId(id);
            if (u is null) return Results.NotFound(new { erro = "Usuário não encontrado." });
            var erro = Validar(req.Nome, req.Perfil, req.Senha, senhaObrigatoria: false);
            if (erro is null && id == ctx.User.Id() && (!req.Ativo || req.Perfil != Perfis.Admin))
                erro = "Você não pode desativar nem tirar o perfil de admin do seu próprio usuário.";
            if (erro is not null) return Results.BadRequest(new { erro });
            u.Nome = req.Nome.Trim();
            u.Perfil = req.Perfil;
            u.Crn = string.IsNullOrWhiteSpace(req.Crn) ? null : req.Crn.Trim();
            u.Ativo = req.Ativo;
            if (!string.IsNullOrEmpty(req.Senha)) u.SenhaHash = hasher.HashPassword(u, req.Senha);
            repo.Atualizar(u);
            return Results.Ok(UsuarioDto.De(u));
        });
    }

    private static string? Validar(string? nome, string? perfil, string? senha, bool senhaObrigatoria)
    {
        if (string.IsNullOrWhiteSpace(nome)) return "Informe o nome.";
        if (!Perfis.Todos.Contains(perfil)) return "Perfil inválido. Use auditor, revisor ou admin.";
        if ((senhaObrigatoria || !string.IsNullOrEmpty(senha)) && (senha?.Length ?? 0) < SenhaMinima)
            return $"A senha precisa ter pelo menos {SenhaMinima} caracteres.";
        return null;
    }

    private static bool EmailValido(string? email) =>
        !string.IsNullOrWhiteSpace(email) && MailAddress.TryCreate(email.Trim(), out _);
}
