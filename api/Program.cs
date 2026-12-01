using System.Text.Json.Serialization;
using Auditoria.Api.Auth;
using Auditoria.Api.Dados;
using Auditoria.Api.Dominio;
using Auditoria.Api.Endpoints;
using Auditoria.Api.Ia;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Identity;
using Microsoft.IdentityModel.Tokens;
using Npgsql;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;

// ---- pastas e dados (modo mock: memória + JSON; o checklist vem de data/perguntas.json) ----
var dataDir = Path.Combine(builder.Environment.ContentRootPath, cfg["DataDir"] ?? "../data");
// MockDir (opcional): onde fica o estado do mock, se for diferente de <DataDir>/mock.
var mockDir = cfg["MockDir"] is { Length: > 0 } m ? Path.Combine(builder.Environment.ContentRootPath, m) : null;
builder.Services.AddSingleton(new Caminhos(dataDir, mockDir));
builder.Services.AddSingleton<LeitorChecklists>();
builder.Services.AddSingleton<IPasswordHasher<Usuario>, PasswordHasher<Usuario>>();
builder.Services.AddSingleton<MockStore>();
builder.Services.AddSingleton<ICadastrosRepo>(sp => sp.GetRequiredService<MockStore>());
builder.Services.AddSingleton<IUsuariosRepo>(sp => sp.GetRequiredService<MockStore>());
builder.Services.AddSingleton<IAuditoriasRepo>(sp => sp.GetRequiredService<MockStore>());

// ---- processamento dos áudios: "mock" (simulado) ou "worker" (fila real no Postgres + worker Python) ----
var modoIa = (cfg["Ia:Modo"] ?? "mock").Trim().ToLowerInvariant();
if (modoIa == "worker")
{
    builder.Services.AddSingleton(NpgsqlDataSource.Create(
        cfg.GetConnectionString("Postgres") ?? throw new InvalidOperationException("ConnectionStrings:Postgres não configurada")));
    builder.Services.AddSingleton<IJobsService, WorkerJobsService>();
}
else if (modoIa == "mock")
{
    builder.Services.AddSingleton<IJobsService, MockJobsService>();
}
else
{
    throw new InvalidOperationException($"Ia:Modo inválido: '{modoIa}'. Use mock ou worker.");
}

// ---- autenticação JWT ----
var jwt = cfg.GetSection("Jwt").Get<JwtOpcoes>() ?? new JwtOpcoes();
if (jwt.Chave.Length < 32)
    throw new InvalidOperationException("Configure Jwt:Chave com pelo menos 32 caracteres (variável de ambiente Jwt__Chave).");
builder.Services.AddSingleton(jwt);
builder.Services.AddSingleton<TokenService>();
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false; // mantém "sub", "role", "name" como foram emitidos
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = jwt.Emissor,
            ValidAudience = jwt.Publico,
            IssuerSigningKey = jwt.ChaveAssinatura(),
            NameClaimType = "name",
            RoleClaimType = "role",
            ClockSkew = TimeSpan.FromMinutes(1),
        };
    });
builder.Services.AddAuthorization();

builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(cfg.GetSection("Cors:Origens").Get<string[]>() ?? [])
    .SetIsOriginAllowedToAllowWildcardSubdomains() // permite "https://*.dominio" nas origens
    .AllowAnyHeader()
    .AllowAnyMethod()));

var app = builder.Build();

// Instancia já na subida: falha cedo se o seed, o checklist ou o banco estiverem com problema.
app.Services.GetRequiredService<IJobsService>();
app.Logger.LogInformation("Modo da IA: {Modo}. Pasta de dados: {Data}", modoIa, app.Services.GetRequiredService<Caminhos>().DataDir);

app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/saude", () => new { ok = true, iaModo = modoIa });
AuthEndpoints.Mapear(app);
AuditoriasEndpoints.Mapear(app);

app.Run();
