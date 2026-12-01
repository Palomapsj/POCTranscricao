using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;
using Microsoft.IdentityModel.Tokens;

namespace Auditoria.Api.Auth;

public sealed class JwtOpcoes
{
    public string Emissor { get; set; } = "auditoria-api";
    public string Publico { get; set; } = "auditoria-web";
    /// <summary>Chave HMAC (mín. 32 caracteres). Em produção vem de variável de ambiente/secret, nunca do repositório.</summary>
    public string Chave { get; set; } = "";
    public int HorasValidade { get; set; } = 12;

    public SymmetricSecurityKey ChaveAssinatura() => new(Encoding.UTF8.GetBytes(Chave));
}

public sealed record UsuarioDto(int Id, string Nome, string Email, string Perfil, string? Crn, bool Ativo, DateTime CriadoEm)
{
    public static UsuarioDto De(Usuario u) => new(u.Id, u.Nome, u.Email, u.Perfil, u.Crn, u.Ativo, u.CriadoEm);
}

public sealed class TokenService(JwtOpcoes opcoes)
{
    public (string Token, DateTime ExpiraEm) Emitir(Usuario u)
    {
        var expira = DateTime.UtcNow.AddHours(opcoes.HorasValidade);
        var token = new JwtSecurityToken(
            issuer: opcoes.Emissor,
            audience: opcoes.Publico,
            claims:
            [
                new Claim(JwtRegisteredClaimNames.Sub, u.Id.ToString()),
                new Claim(JwtRegisteredClaimNames.Email, u.Email),
                new Claim("name", u.Nome),
                new Claim("role", u.Perfil),
            ],
            expires: expira,
            signingCredentials: new SigningCredentials(opcoes.ChaveAssinatura(), SecurityAlgorithms.HmacSha256));
        return (new JwtSecurityTokenHandler().WriteToken(token), expira);
    }
}

public static class UsuarioAtual
{
    public static int? Id(this ClaimsPrincipal user) =>
        int.TryParse(user.FindFirstValue(JwtRegisteredClaimNames.Sub), out var id) ? id : null;

    /// <summary>Usuário logado, relido do repositório (um usuário desativado perde o acesso na hora).</summary>
    public static Usuario? Carregar(this ClaimsPrincipal user, IUsuariosRepo repo) =>
        user.Id() is { } id && repo.PorId(id) is { Ativo: true } u ? u : null;
}
