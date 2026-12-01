using Auditoria.Api.Dominio;

namespace Auditoria.Api.Dados;

// Contratos de acesso a dados. Hoje a implementação é mock (memória + JSON, em MockStore.cs);
// a versão em Postgres entra depois sem mudar os endpoints.

public interface ICadastrosRepo
{
    IReadOnlyList<Cliente> Clientes();
    Cliente? Cliente(string id);
    IReadOnlyList<Unidade> Unidades(string? clienteId = null);
    Unidade? Unidade(string id);
    IReadOnlyList<ChecklistDef> Checklists(string? clienteId = null);
    ChecklistDef? Checklist(string id);
    IReadOnlyList<Pergunta> Itens(string checklistId);
}

public interface IUsuariosRepo
{
    IReadOnlyList<Usuario> Listar();
    Usuario? PorId(int id);
    Usuario? PorEmail(string email);
    Usuario Criar(Usuario usuario);
    void Atualizar(Usuario usuario);
}

public interface IAuditoriasRepo
{
    IReadOnlyList<AuditoriaRegistro> Listar();
    AuditoriaRegistro? Buscar(int id);
    AuditoriaRegistro Criar(AuditoriaRegistro auditoria);
    void Atualizar(AuditoriaRegistro auditoria);
    void Excluir(int id);
}
