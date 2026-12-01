using System.Text.Json;
using Auditoria.Api.Dominio;
using Microsoft.AspNetCore.Identity;

namespace Auditoria.Api.Dados;

/// <summary>Tudo o que o modo mock guarda. Salvo em data/mock/estado.json a cada mudança.</summary>
public sealed class EstadoMock
{
    public List<Usuario> Usuarios { get; set; } = [];
    public List<AuditoriaRegistro> Auditorias { get; set; } = [];
    public List<Job> Jobs { get; set; } = [];
    public int ProximoUsuario { get; set; } = 1;
    public int ProximaAuditoria { get; set; } = 1;
    public long ProximoJob { get; set; } = 1;
}

internal sealed record SeedUsuario(string Nome, string Email, string Perfil, string? Crn, string Senha);
internal sealed record Seed(List<Cliente> Clientes, List<Unidade> Unidades, List<ChecklistDef> Checklists, List<SeedUsuario> Usuarios);

/// <summary>
/// "Banco" do modo mock: cadastros fixos vindos de Mock/seed.json e estado (usuários, auditorias, jobs)
/// em memória, persistido em JSON. Implementa os repositórios; trocar por Postgres depois não afeta os endpoints.
/// </summary>
public sealed class MockStore : ICadastrosRepo, IUsuariosRepo, IAuditoriasRepo
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    private readonly object _lock = new();
    private readonly string _arquivoEstado;
    private readonly LeitorChecklists _leitor;
    private readonly Seed _seed;
    private readonly EstadoMock _estado;

    public MockStore(Caminhos caminhos, LeitorChecklists leitor, IPasswordHasher<Usuario> hasher, IWebHostEnvironment env)
    {
        _leitor = leitor;
        _seed = JsonSerializer.Deserialize<Seed>(File.ReadAllText(Path.Combine(env.ContentRootPath, "Mock", "seed.json")), Json)
                ?? throw new InvalidOperationException("Mock/seed.json vazio");
        Directory.CreateDirectory(caminhos.MockDir);
        _arquivoEstado = Path.Combine(caminhos.MockDir, "estado.json");
        _estado = File.Exists(_arquivoEstado)
            ? JsonSerializer.Deserialize<EstadoMock>(File.ReadAllText(_arquivoEstado), Json) ?? new EstadoMock()
            : new EstadoMock();

        // Usuários de teste do seed entram uma vez (se o e-mail ainda não existir).
        foreach (var s in _seed.Usuarios.Where(s => _estado.Usuarios.All(u => !Igual(u.Email, s.Email))))
        {
            var u = new Usuario { Id = _estado.ProximoUsuario++, Nome = s.Nome, Email = s.Email, Perfil = s.Perfil, Crn = s.Crn };
            u.SenhaHash = hasher.HashPassword(u, s.Senha);
            _estado.Usuarios.Add(u);
        }
        Salvar();
    }

    private static bool Igual(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>Executa uma alteração no estado sob lock e grava o arquivo.</summary>
    public T Alterar<T>(Func<EstadoMock, T> alteracao)
    {
        lock (_lock)
        {
            var r = alteracao(_estado);
            Salvar();
            return r;
        }
    }

    public T Ler<T>(Func<EstadoMock, T> leitura)
    {
        lock (_lock) return leitura(_estado);
    }

    private void Salvar()
    {
        var tmp = _arquivoEstado + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(_estado, Json));
        File.Move(tmp, _arquivoEstado, overwrite: true);
    }

    // ---- ICadastrosRepo ----
    public IReadOnlyList<Cliente> Clientes() => _seed.Clientes;
    public Cliente? Cliente(string id) => _seed.Clientes.FirstOrDefault(c => c.Id == id);
    public IReadOnlyList<Unidade> Unidades(string? clienteId = null) =>
        _seed.Unidades.Where(u => clienteId is null || u.ClienteId == clienteId).ToList();
    public Unidade? Unidade(string id) => _seed.Unidades.FirstOrDefault(u => u.Id == id);
    public IReadOnlyList<ChecklistDef> Checklists(string? clienteId = null) =>
        _seed.Checklists.Where(c => clienteId is null || c.ClienteId is null || c.ClienteId == clienteId).ToList();
    public ChecklistDef? Checklist(string id) => _seed.Checklists.FirstOrDefault(c => c.Id == id);
    public IReadOnlyList<Pergunta> Itens(string checklistId) =>
        _leitor.Ler((Checklist(checklistId) ?? throw new KeyNotFoundException(checklistId)).Arquivo);

    // ---- IUsuariosRepo ----
    public IReadOnlyList<Usuario> Listar() => Ler(e => e.Usuarios.ToList());
    public Usuario? PorId(int id) => Ler(e => e.Usuarios.FirstOrDefault(u => u.Id == id));
    public Usuario? PorEmail(string email) => Ler(e => e.Usuarios.FirstOrDefault(u => Igual(u.Email, email)));
    public Usuario Criar(Usuario usuario) => Alterar(e =>
    {
        usuario.Id = e.ProximoUsuario++;
        e.Usuarios.Add(usuario);
        return usuario;
    });
    public void Atualizar(Usuario usuario) => Alterar(e =>
    {
        e.Usuarios[e.Usuarios.FindIndex(u => u.Id == usuario.Id)] = usuario;
        return true;
    });

    // ---- IAuditoriasRepo ----
    IReadOnlyList<AuditoriaRegistro> IAuditoriasRepo.Listar() => Ler(e => e.Auditorias.ToList());
    public AuditoriaRegistro? Buscar(int id) => Ler(e => e.Auditorias.FirstOrDefault(a => a.Id == id));
    public AuditoriaRegistro Criar(AuditoriaRegistro auditoria) => Alterar(e =>
    {
        auditoria.Id = e.ProximaAuditoria++;
        auditoria.ChaveJobs = $"web-{auditoria.Id}-{Guid.NewGuid().ToString("N")[..8]}";
        e.Auditorias.Add(auditoria);
        return auditoria;
    });
    public void Atualizar(AuditoriaRegistro auditoria) => Alterar(e =>
    {
        e.Auditorias[e.Auditorias.FindIndex(a => a.Id == auditoria.Id)] = auditoria;
        return true;
    });
    public void Excluir(int id) => Alterar(e =>
    {
        e.Auditorias.RemoveAll(a => a.Id == id);
        return true;
    });
}
