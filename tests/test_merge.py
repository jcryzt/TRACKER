"""
test_merge.py — Testes de lógica de merge multi-seed.

Cobre:
  - load_data(): merge de múltiplos tracker_*_data.json
  - Dedup por ID com vitória do arquivo mais recente (_modified_at DESC)
  - Combinação de itens e projetos de fontes distintas
  - Estrutura padrão quando não há arquivos
"""

import pytest
import app as tracker_app
from tests.conftest import ADMIN, OTHER, make_data, _ts


class TestLoadDataMerge:
    """Garante o comportamento correto do merge multi-seed."""

    def test_arquivo_mais_recente_vence_conflito(self, ctx):
        """Quando dois arquivos têm o mesmo item, o mais recente (_modified_at) vence."""
        item_velho = {"id": "item-1", "title": "Versão Velha",  "project_id": "p1", "owner_id": OTHER["id"]}
        item_novo  = {"id": "item-1", "title": "Versão Nova",   "project_id": "p1", "owner_id": ADMIN["id"]}

        # Arquivo mais antigo (1 hora atrás)
        ctx.write_data(
            make_data(items=[item_velho], ts_offset=-3600),
            "tracker_old_data.json",
        )
        # Arquivo mais recente (agora)
        ctx.write_data(
            make_data(items=[item_novo], ts_offset=0),
            "tracker_new_data.json",
        )

        data = tracker_app.load_data()
        titulos = [i["title"] for i in data["items"] if i["id"] == "item-1"]
        assert titulos == ["Versão Nova"], "O arquivo mais recente deve ganhar no dedup"

    def test_arquivo_mais_antigo_nao_sobrescreve_novo(self, ctx):
        """Garantia inversa: arquivo antigo não sobrescreve o novo."""
        item_antigo = {"id": "item-x", "title": "Antigo", "project_id": "p1", "owner_id": "u1"}
        item_atual  = {"id": "item-x", "title": "Atual",  "project_id": "p1", "owner_id": "u1"}

        ctx.write_data(make_data(items=[item_atual],  ts_offset=0),     "tracker_a_data.json")
        ctx.write_data(make_data(items=[item_antigo], ts_offset=-7200),  "tracker_b_data.json")

        data = tracker_app.load_data()
        result = next(i for i in data["items"] if i["id"] == "item-x")
        assert result["title"] == "Atual"

    def test_itens_de_arquivos_diferentes_sao_combinados(self, ctx):
        """Itens distintos de arquivos separados aparecem todos no merge."""
        ctx.write_data(
            make_data(items=[{"id": "a", "title": "A", "project_id": "p1", "owner_id": "u1"}]),
            "tracker_ana_data.json",
        )
        ctx.write_data(
            make_data(items=[{"id": "b", "title": "B", "project_id": "p1", "owner_id": "u2"}]),
            "tracker_bob_data.json",
        )

        data = tracker_app.load_data()
        ids = {i["id"] for i in data["items"]}
        assert {"a", "b"}.issubset(ids)

    def test_dedup_mesmo_item_em_dois_arquivos(self, ctx):
        """O mesmo item em dois arquivos aparece apenas uma vez após o merge."""
        item = {"id": "dup", "title": "Dup", "project_id": "p1", "owner_id": "u1"}
        ctx.write_data(make_data(items=[item]), "tracker_a_data.json")
        ctx.write_data(make_data(items=[item]), "tracker_b_data.json")

        data = tracker_app.load_data()
        assert len([i for i in data["items"] if i["id"] == "dup"]) == 1

    def test_projetos_de_arquivos_diferentes_combinados(self, ctx):
        """Projetos de arquivos separados são todos incluídos no merge."""
        ctx.write_data(
            make_data(projects=[{"id": "p1", "name": "Proj1", "owner_email": "a@example.invalid"}]),
            "tracker_a_data.json",
        )
        ctx.write_data(
            make_data(projects=[{"id": "p2", "name": "Proj2", "owner_email": "b@example.invalid"}]),
            "tracker_b_data.json",
        )

        data = tracker_app.load_data()
        ids = {p["id"] for p in data["projects"]}
        assert {"p1", "p2"}.issubset(ids)

    def test_sem_arquivos_retorna_estrutura_valida(self, ctx):
        """Sem nenhum arquivo em KIT_DIR, retorna estrutura padrão sem erros."""
        data = tracker_app.load_data()
        for chave in ["projects", "items", "users", "contacts", "calendario", "flowcharts"]:
            assert chave in data
            assert isinstance(data[chave], list)

    def test_tres_arquivos_dedup_correto(self, ctx):
        """Três arquivos com o mesmo item: apenas o mais recente prevalece."""
        item_base  = {"id": "tri", "project_id": "p1", "owner_id": "u1"}

        ctx.write_data(make_data(items=[{**item_base, "title": "Hora-2"}], ts_offset=-7200), "tracker_c_data.json")
        ctx.write_data(make_data(items=[{**item_base, "title": "Hora-1"}], ts_offset=-3600), "tracker_b_data.json")
        ctx.write_data(make_data(items=[{**item_base, "title": "Agora"}],  ts_offset=0),     "tracker_a_data.json")

        data = tracker_app.load_data()
        result = next(i for i in data["items"] if i["id"] == "tri")
        assert result["title"] == "Agora"

    def test_usuarios_de_arquivos_diferentes_combinados(self, ctx):
        """Users de arquivos separados são todos incluídos (sem dedup por email, por id)."""
        u1 = {"id": "uid-1", "name": "User1", "email": "u1@example.invalid", "role": "membro"}
        u2 = {"id": "uid-2", "name": "User2", "email": "u2@example.invalid", "role": "membro"}

        ctx.write_data(make_data(users=[u1]), "tracker_a_data.json")
        ctx.write_data(make_data(users=[u2]), "tracker_b_data.json")

        data = tracker_app.load_data()
        ids = {u["id"] for u in data["users"]}
        assert {"uid-1", "uid-2"}.issubset(ids)
