"""
test_permissions.py — Testes unitários de lógica de permissões.

Cobre:
  - _can_edit_project(): todos os caminhos de autorização
  - _add_project_perm() / _remove_project_perm(): mutação do config
  - _get_user_role(): prioridade config → data → fallback
"""

import pytest
import services as tracker_app
from tests.conftest import (
    ADMIN, LIDER, MEMBRO, OTHER,
    make_data, make_config,
)


# ─────────────────────────────────────────────────────────────────────────────
# _can_edit_project
# ─────────────────────────────────────────────────────────────────────────────

class TestCanEditProject:
    """Verifica a lógica central de autorização por projeto."""

    def test_owner_email_no_config_concede_acesso(self, ctx):
        """owner_email no projeto concede acesso mesmo sem project_permissions no config."""
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": MEMBRO["email"]}]
        )
        result = tracker_app._can_edit_project(MEMBRO["email"], "p1", data)
        assert result is True

    def test_email_em_owners_concede_acesso(self, ctx):
        """Email listado em owners[] do config concede acesso."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project(MEMBRO["email"], "p1", data) is True

    def test_email_em_allowed_concede_acesso(self, ctx):
        """Email em allowed[] concede acesso para editar itens."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": [MEMBRO["email"]]}
        }))
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project(MEMBRO["email"], "p1", data) is True

    def test_allowed_negado_com_owners_only(self, ctx):
        """Email em allowed[] é negado quando owners_only=True (editar config do projeto)."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": [MEMBRO["email"]]}
        }))
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project(MEMBRO["email"], "p1", data, owners_only=True) is False

    def test_sem_permissao_acesso_negado(self, ctx):
        """Email sem nenhuma permissão é negado."""
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project(MEMBRO["email"], "p1", data) is False

    def test_comparacao_case_insensitive(self, ctx):
        """Comparação de email ignora maiúsculas/minúsculas."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": ["Membro@EXAMPLE.INVALID"], "allowed": []}
        }))
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project("membro@example.invalid", "p1", data) is True

    def test_projeto_inexistente_retorna_false(self, ctx):
        """Projeto que não existe retorna False."""
        data = make_data()
        assert tracker_app._can_edit_project(MEMBRO["email"], "nao-existe", data) is False

    def test_owners_tem_acesso_owners_only(self, ctx):
        """Email em owners[] passa também no modo owners_only=True."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        data = make_data(
            projects=[{"id": "p1", "name": "X", "owner_email": OTHER["email"]}]
        )
        assert tracker_app._can_edit_project(MEMBRO["email"], "p1", data, owners_only=True) is True


# ─────────────────────────────────────────────────────────────────────────────
# _add_project_perm / _remove_project_perm
# ─────────────────────────────────────────────────────────────────────────────

class TestProjectPermHelpers:
    """Verifica mutações do project_permissions no config."""

    def test_add_como_owner(self, ctx):
        """_add_project_perm adiciona corretamente em owners."""
        ctx.write_config(make_config())
        tracker_app._add_project_perm("p1", MEMBRO["email"], "owners")
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] in perms["owners"]
        assert MEMBRO["email"] not in perms["allowed"]

    def test_add_como_allowed(self, ctx):
        """_add_project_perm adiciona corretamente em allowed."""
        ctx.write_config(make_config())
        tracker_app._add_project_perm("p1", MEMBRO["email"], "allowed")
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] in perms["allowed"]
        assert MEMBRO["email"] not in perms["owners"]

    def test_promocao_remove_de_allowed(self, ctx):
        """Promover allowed → owner remove da lista allowed (sem duplicatas cross-lista)."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [], "allowed": [MEMBRO["email"]]}
        }))
        tracker_app._add_project_perm("p1", MEMBRO["email"], "owners")
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] in  perms["owners"]
        assert MEMBRO["email"] not in perms["allowed"]

    def test_rebaixamento_remove_de_owners(self, ctx):
        """Rebaixar owner → allowed remove da lista owners."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        tracker_app._add_project_perm("p1", MEMBRO["email"], "allowed")
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] not in perms["owners"]
        assert MEMBRO["email"] in  perms["allowed"]

    def test_sem_duplicatas_ao_adicionar(self, ctx):
        """Adicionar o mesmo email duas vezes não cria duplicatas."""
        ctx.write_config(make_config())
        tracker_app._add_project_perm("p1", MEMBRO["email"], "owners")
        tracker_app._add_project_perm("p1", MEMBRO["email"], "owners")
        perms = tracker_app._get_project_perms("p1")
        assert perms["owners"].count(MEMBRO["email"]) == 1

    def test_remove_de_owners(self, ctx):
        """_remove_project_perm remove da lista owners."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        tracker_app._remove_project_perm("p1", MEMBRO["email"])
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] not in perms["owners"]

    def test_remove_de_allowed(self, ctx):
        """_remove_project_perm remove da lista allowed."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [], "allowed": [MEMBRO["email"]]}
        }))
        tracker_app._remove_project_perm("p1", MEMBRO["email"])
        perms = tracker_app._get_project_perms("p1")
        assert MEMBRO["email"] not in perms["allowed"]

    def test_remove_email_inexistente_nao_explode(self, ctx):
        """Remover um email que não existe não lança exceção."""
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [], "allowed": []}
        }))
        tracker_app._remove_project_perm("p1", "nao_existe@example.invalid")  # não deve lançar
        perms = tracker_app._get_project_perms("p1")
        assert perms["owners"] == []

    def test_projeto_sem_perms_retorna_estrutura_padrao(self, ctx):
        """Projeto sem entrada no config retorna {owners: [], allowed: []}."""
        ctx.write_config(make_config())
        perms = tracker_app._get_project_perms("inexistente")
        assert perms == {"owners": [], "allowed": []}


# ─────────────────────────────────────────────────────────────────────────────
# _get_user_role
# ─────────────────────────────────────────────────────────────────────────────

class TestGetUserRole:
    """Verifica prioridade config → data → fallback para papéis de usuário."""

    def test_role_lido_dos_dados(self, ctx):
        """Role retornado de data['users'] quando usuário não está no config."""
        data = make_data(users=[{**MEMBRO, "role": "membro"}])
        ctx.write_data(data)
        role = tracker_app._get_user_role(MEMBRO["id"], data, email=MEMBRO["email"])
        assert role == "membro"

    def test_config_sobrescreve_dados_admin(self, ctx):
        """Config é fonte de autoridade — papel admin no config vale mesmo se data diz membro."""
        data = make_data(users=[{**ADMIN, "role": "membro"}])  # data diz membro
        ctx.write_data(data)
        # Config diz admin
        ctx.write_config(make_config(analysts=[{"email": ADMIN["email"], "role": "admin"}]))
        role = tracker_app._get_user_role(ADMIN["id"], data, email=ADMIN["email"])
        assert role == "admin"

    def test_config_sobrescreve_dados_lider(self, ctx):
        """Config promovendo membro para lider é respeitado."""
        data = make_data(users=[{**MEMBRO, "role": "membro"}])
        ctx.write_data(data)
        ctx.write_config(make_config(analysts=[{"email": MEMBRO["email"], "role": "lider"}]))
        role = tracker_app._get_user_role(MEMBRO["id"], data, email=MEMBRO["email"])
        assert role == "lider"

    def test_usuario_desconhecido_retorna_membro(self, ctx):
        """Usuário sem registro retorna 'membro' como fallback seguro."""
        data = make_data()
        ctx.write_data(data)
        role = tracker_app._get_user_role("id-inexistente", data)
        assert role == "membro"

    def test_role_sem_email_usa_user_id(self, ctx):
        """Quando email não é passado, a função resolve pelo user_id em data['users']."""
        data = make_data(users=[{**LIDER, "role": "lider"}])
        ctx.write_data(data)
        # Sem email — deve resolver pelo id
        role = tracker_app._get_user_role(LIDER["id"], data)
        assert role == "lider"
