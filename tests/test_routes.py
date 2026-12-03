"""
test_routes.py — Testes de integração dos endpoints Flask.

Cobre:
  - Auth: 401 sem token, 200 com token mockado
  - GET /api/items e /api/projects
  - POST /api/projects: auto-registro de owner
  - PUT /api/items/<id>: controle de acesso por papel e permissão de projeto
  - DELETE /api/items/<id>: controle de acesso
  - PUT /api/projects/<id>: só dono / owner / admin pode editar
  - GET+POST+POST /api/project-permissions/<pid>: gerenciamento de acessos
"""

import pytest
import services as tracker_app
from tests.conftest import (
    ADMIN, LIDER, MEMBRO, OTHER,
    make_data, make_config,
)

from unittest.mock import patch


# ─────────────────────────────────────────────────────────────────────────────
# Helpers internos
# ─────────────────────────────────────────────────────────────────────────────

def _proj(pid="p1", owner=OTHER):
    return {"id": pid, "name": f"Proj {pid}",
            "owner_id": owner["id"], "owner_email": owner["email"]}


def _item(iid="i1", owner=OTHER, pid="p1"):
    return {"id": iid, "title": "Item Original", "project_id": pid,
            "owner_id": owner["id"], "owner_name": owner["name"]}


# ─────────────────────────────────────────────────────────────────────────────
# Autenticação
# ─────────────────────────────────────────────────────────────────────────────

class TestAutenticacao:

    def test_sem_token_retorna_401(self, ctx, monkeypatch):
        """Rotas protegidas retornam 401 quando não há token."""
        monkeypatch.setattr(__import__("auth"), "current_user", lambda: None)
        r = ctx.client.get("/api/projects")
        assert r.status_code == 401
        assert r.get_json().get("code") == "UNAUTHENTICATED"

    def test_com_token_mockado_retorna_200(self, ctx):
        """Token mockado permite acesso às rotas protegidas."""
        ctx.write_data(make_data())
        r = ctx.client.get("/api/projects")
        assert r.status_code == 200


# ─────────────────────────────────────────────────────────────────────────────
# GET /api/items
# ─────────────────────────────────────────────────────────────────────────────

class TestGetItems:

    def test_retorna_todos_os_itens(self, ctx):
        ctx.write_data(make_data(items=[
            _item("i1"), _item("i2"),
        ]))
        r = ctx.client.get("/api/items")
        assert r.status_code == 200
        assert len(r.get_json()) == 2

    def test_filtra_por_projeto(self, ctx):
        ctx.write_data(make_data(items=[
            _item("i1", pid="p1"),
            _item("i2", pid="p2"),
        ]))
        r = ctx.client.get("/api/items?project=p1")
        items = r.get_json()
        assert len(items) == 1
        assert items[0]["project_id"] == "p1"

    def test_projeto_inexistente_retorna_lista_vazia(self, ctx):
        ctx.write_data(make_data(items=[_item("i1", pid="p1")]))
        r = ctx.client.get("/api/items?project=nao-existe")
        assert r.get_json() == []


# ─────────────────────────────────────────────────────────────────────────────
# PUT /api/items/<id>
# ─────────────────────────────────────────────────────────────────────────────

class TestUpdateItem:

    def test_dono_do_item_pode_editar(self, ctx):
        """Usuário pode editar seu próprio item, independente do projeto."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=MEMBRO)],
        ))
        r = ctx.client.put("/api/items/i1", json={"title": "Editado"})
        assert r.status_code == 200
        assert r.get_json()["title"] == "Editado"

    def test_membro_nao_pode_editar_item_alheio(self, ctx):
        """Membro sem permissão de projeto não pode editar itens de outros."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
        ))
        r = ctx.client.put("/api/items/i1", json={"title": "Hack"})
        assert r.status_code == 403

    def test_admin_pode_editar_qualquer_item(self, ctx):
        """Admin ignora ownership — pode editar qualquer item."""
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        r = ctx.client.put("/api/items/i1", json={"title": "Admin editou"})
        assert r.status_code == 200

    def test_lider_pode_editar_qualquer_item(self, ctx):
        """Lider também pode editar itens de qualquer owner."""
        ctx.set_user(LIDER)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
            users=[{**LIDER, "role": "lider"}],
        ))
        r = ctx.client.put("/api/items/i1", json={"title": "Lider editou"})
        assert r.status_code == 200

    def test_usuario_em_allowed_pode_editar_item_do_projeto(self, ctx):
        """Usuário na lista allowed[] do projeto pode editar itens dele."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": [MEMBRO["email"]]}
        }))
        r = ctx.client.put("/api/items/i1", json={"title": "Autorizado"})
        assert r.status_code == 200

    def test_owner_email_do_projeto_concede_edicao(self, ctx):
        """owner_email do projeto concede acesso via fallback (sem config explícito)."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "P", "owner_email": MEMBRO["email"]}],
            items=[_item(owner=OTHER)],
        ))
        r = ctx.client.put("/api/items/i1", json={"title": "Owner via email"})
        assert r.status_code == 200

    def test_item_inexistente_retorna_404(self, ctx):
        ctx.write_data(make_data())
        r = ctx.client.put("/api/items/nao-existe", json={"title": "X"})
        assert r.status_code == 404

    def test_edicao_persiste_titulo(self, ctx):
        """Após PUT bem-sucedido, o título é de fato alterado.
        Usa tracker_membro_data.json para que o save_data() sobrescreva o mesmo arquivo
        e não haja ambiguidade de timestamp no merge."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=MEMBRO)],
        ), "tracker_membro_data.json")
        ctx.client.put("/api/items/i1", json={"title": "Persistido"})
        ctx.reset()  # invalida cache
        r = ctx.client.get("/api/items")
        item = next(i for i in r.get_json() if i["id"] == "i1")
        assert item["title"] == "Persistido"


# ─────────────────────────────────────────────────────────────────────────────
# DELETE /api/items/<id>
# ─────────────────────────────────────────────────────────────────────────────

class TestDeleteItem:

    def test_dono_pode_deletar_proprio_item(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=MEMBRO)],
        ))
        r = ctx.client.delete("/api/items/i1")
        assert r.status_code == 200
        assert r.get_json().get("ok") is True

    def test_membro_nao_pode_deletar_item_alheio(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
        ))
        r = ctx.client.delete("/api/items/i1")
        assert r.status_code == 403

    def test_admin_pode_deletar_qualquer_item(self, ctx):
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        r = ctx.client.delete("/api/items/i1")
        assert r.status_code == 200

    def test_usuario_em_allowed_pode_deletar_item(self, ctx):
        """allowed[] também vale para DELETE."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=OTHER)],
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": [MEMBRO["email"]]}
        }))
        r = ctx.client.delete("/api/items/i1")
        assert r.status_code == 200

    def test_item_inexistente_retorna_404(self, ctx):
        ctx.write_data(make_data())
        r = ctx.client.delete("/api/items/nao-existe")
        assert r.status_code == 404

    def test_delete_remove_item_da_lista(self, ctx):
        """Após DELETE, o item não aparece mais no GET.
        Usa o mesmo arquivo que save_data() vai sobrescrever (tracker_membro_data.json),
        para evitar que o merge traga o item de volta de um arquivo antigo."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            items=[_item(owner=MEMBRO)],
        ), "tracker_membro_data.json")   # mesmo arquivo que _get_data_file('membro@example.invalid') usa
        ctx.client.delete("/api/items/i1")
        ctx.reset()
        r = ctx.client.get("/api/items")
        assert not any(i["id"] == "i1" for i in r.get_json())


# ─────────────────────────────────────────────────────────────────────────────
# GET + POST /api/projects
# ─────────────────────────────────────────────────────────────────────────────

class TestProjects:

    def test_get_projects_retorna_lista(self, ctx):
        ctx.write_data(make_data(projects=[_proj("p1"), _proj("p2")]))
        r = ctx.client.get("/api/projects")
        assert r.status_code == 200
        assert len(r.get_json()) == 2

    def test_add_project_define_owner(self, ctx):
        """POST /api/projects preenche owner_id e owner_email com o usuário atual."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data())
        ctx.write_config(make_config())
        r = ctx.client.post("/api/projects", json={"name": "Novo Projeto"})
        assert r.status_code == 201
        proj = r.get_json()
        assert proj["owner_email"] == MEMBRO["email"]
        assert proj["owner_id"]    == MEMBRO["id"]

    def test_add_project_registra_criador_como_owner_no_config(self, ctx):
        """Após POST, o criador aparece em owners[] no project_permissions."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data())
        ctx.write_config(make_config())
        r = ctx.client.post("/api/projects", json={"name": "Auto-perm"})
        assert r.status_code == 201
        proj_id = r.get_json()["id"]
        perms = tracker_app._get_project_perms(proj_id)
        assert MEMBRO["email"] in perms["owners"]

    def test_add_project_retorna_id_unico(self, ctx):
        """Dois projetos criados têm IDs diferentes."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data())
        ctx.write_config(make_config())
        r1 = ctx.client.post("/api/projects", json={"name": "P1"})
        ctx.reset()
        r2 = ctx.client.post("/api/projects", json={"name": "P2"})
        assert r1.get_json()["id"] != r2.get_json()["id"]


# ─────────────────────────────────────────────────────────────────────────────
# PUT /api/projects/<pid>
# ─────────────────────────────────────────────────────────────────────────────

class TestUpdateProject:

    def test_dono_pode_editar_projeto(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "Proj",
                       "owner_id": MEMBRO["id"], "owner_email": MEMBRO["email"]}]
        ))
        r = ctx.client.put("/api/projects/p1", json={"name": "Atualizado"})
        assert r.status_code == 200
        assert r.get_json()["name"] == "Atualizado"

    def test_nao_dono_nao_pode_editar_projeto(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(projects=[_proj(owner=OTHER)]))
        r = ctx.client.put("/api/projects/p1", json={"name": "Hack"})
        assert r.status_code == 403

    def test_admin_pode_editar_qualquer_projeto(self, ctx):
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        r = ctx.client.put("/api/projects/p1", json={"name": "Admin editou"})
        assert r.status_code == 200

    def test_owner_no_config_pode_editar_projeto(self, ctx):
        """Usuário em owners[] do config pode editar o projeto mesmo sem ser owner_id."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(projects=[_proj(owner=OTHER)]))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        r = ctx.client.put("/api/projects/p1", json={"name": "Config Owner"})
        assert r.status_code == 200


# ─────────────────────────────────────────────────────────────────────────────
# DELETE /api/projects/<pid>
# ─────────────────────────────────────────────────────────────────────────────

class TestDeleteProject:

    def test_dono_pode_deletar_projeto(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "P",
                       "owner_id": MEMBRO["id"], "owner_email": MEMBRO["email"]}]
        ))
        r = ctx.client.delete("/api/projects/p1")
        assert r.status_code == 200

    def test_nao_dono_nao_pode_deletar_projeto(self, ctx):
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(projects=[_proj(owner=OTHER)]))
        r = ctx.client.delete("/api/projects/p1")
        assert r.status_code == 403

    def test_delete_projeto_remove_seus_itens(self, ctx):
        """Deletar projeto também remove seus itens do dataset."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "P",
                       "owner_id": MEMBRO["id"], "owner_email": MEMBRO["email"]}],
            items=[_item("i1", owner=MEMBRO, pid="p1"),
                   _item("i2", owner=MEMBRO, pid="p1")],
        ), "tracker_membro_data.json")   # mesmo arquivo que save_data() vai sobrescrever
        ctx.client.delete("/api/projects/p1")
        ctx.reset()
        r = ctx.client.get("/api/items")
        assert all(i["project_id"] != "p1" for i in r.get_json())


# ─────────────────────────────────────────────────────────────────────────────
# /api/project-permissions
# ─────────────────────────────────────────────────────────────────────────────

class TestProjectPermissionsAPI:

    def test_get_retorna_dict_de_permissoes(self, ctx):
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [ADMIN["email"]], "allowed": [MEMBRO["email"]]}
        }))
        r = ctx.client.get("/api/project-permissions")
        assert r.status_code == 200
        data = r.get_json()
        assert "p1" in data
        assert ADMIN["email"] in data["p1"]["owners"]

    def test_owner_pode_adicionar_allowed(self, ctx):
        """Dono de projeto pode adicionar outros usuários em allowed."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "P",
                       "owner_id": MEMBRO["id"], "owner_email": MEMBRO["email"]}]
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": []}
        }))
        r = ctx.client.post("/api/project-permissions/p1/add",
                            json={"email": "novo@example.invalid", "type": "allowed"})
        assert r.status_code == 200
        assert "novo@example.invalid" in r.get_json()["perms"]["allowed"]

    def test_nao_owner_nao_pode_adicionar_permissao(self, ctx):
        """Membro sem ownership não pode gerenciar acessos do projeto."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(projects=[_proj(owner=OTHER)]))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": []}
        }))
        r = ctx.client.post("/api/project-permissions/p1/add",
                            json={"email": "hacker@example.invalid", "type": "allowed"})
        assert r.status_code == 403

    def test_admin_pode_adicionar_permissao_em_qualquer_projeto(self, ctx):
        """Admin pode gerenciar acessos de qualquer projeto."""
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=OTHER)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [OTHER["email"]], "allowed": []}
        }))
        r = ctx.client.post("/api/project-permissions/p1/add",
                            json={"email": "novo@example.invalid", "type": "allowed"})
        assert r.status_code == 200

    def test_owner_pode_remover_permissao(self, ctx):
        """Dono pode remover um usuário da lista allowed."""
        ctx.set_user(MEMBRO)
        ctx.write_data(make_data(
            projects=[{"id": "p1", "name": "P",
                       "owner_id": MEMBRO["id"], "owner_email": MEMBRO["email"]}]
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [MEMBRO["email"]], "allowed": ["alvo@example.invalid"]}
        }))
        r = ctx.client.post("/api/project-permissions/p1/remove",
                            json={"email": "alvo@example.invalid"})
        assert r.status_code == 200
        assert "alvo@example.invalid" not in r.get_json()["perms"]["allowed"]

    def test_add_sem_email_retorna_400(self, ctx):
        """Requisição sem campo email retorna 400."""
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=ADMIN)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [ADMIN["email"]], "allowed": []}
        }))
        r = ctx.client.post("/api/project-permissions/p1/add",
                            json={"type": "allowed"})  # sem email
        assert r.status_code == 400

    def test_add_tipo_invalido_retorna_400(self, ctx):
        """Tipo de permissão inválido retorna 400."""
        ctx.set_user(ADMIN)
        ctx.write_data(make_data(
            projects=[_proj(owner=ADMIN)],
            users=[{**ADMIN, "role": "admin"}],
        ))
        ctx.write_config(make_config(project_permissions={
            "p1": {"owners": [ADMIN["email"]], "allowed": []}
        }))
        r = ctx.client.post("/api/project-permissions/p1/add",
                            json={"email": "x@example.invalid", "type": "superadmin"})
        assert r.status_code == 400
