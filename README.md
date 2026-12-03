# Tracker - servidor local

Aplicacao Flask com quatro telas: Mapa, Kanban, Processos e Calendario. Uma unica maquina hospeda o sistema e o SQLite; a equipe acessa pelo navegador. Nao ha instalacao nos computadores dos usuarios nem sincronizacao de JSON por analista.

## Estrutura

- `app.py`: cria a aplicacao e controla as transacoes HTTP.
- `routes.py`: endpoints usados pela interface.
- `services.py`: regras de negocio, papeis e permissoes.
- `database.py`: persistencia SQLite e backup consistente.
- `auth.py`: login Microsoft e sessoes individuais por navegador.
- `settings.py`: configuracao do servidor.
- `migration.py`: importacao explicita dos JSON antigos.
- `serve.py`: servidor de producao Waitress.
- `templates/` e `static/`: HTML, CSS e JavaScript. O JavaScript fica em `static/js/`, um arquivo por tela (`itens.js` para Kanban e Processos, `mapa.js`, `calendario.js`), mais `core.js` (comum), `contatos.js`, `seeds.js` e `main.js` (inicialização, carregado por último).
- `tests/`: testes sem acesso a contas ou dados reais.

## Preparar o servidor

Use Python 3.10 ou superior.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Preencha o `.env` somente na maquina servidora:

| Variavel | Finalidade |
|---|---|
| `TRACKER_SECRET_KEY` | Chave aleatoria permanente para assinar cookies; gere com `python -c "import secrets; print(secrets.token_hex(32))"` |
| `TRACKER_DATA_DIR` | Pasta do disco local onde fica o banco; fora do OneDrive, compartilhamentos e repositorio |
| `TRACKER_CLIENT_ID`, `TRACKER_CLIENT_SECRET`, `TRACKER_TENANT_ID` | Aplicativo Web Microsoft Entra registrado no tenant da empresa |
| `TRACKER_REDIRECT_URI` | URL HTTPS do servidor terminando em `/auth/callback`, cadastrada exatamente no Entra |
| `TRACKER_ADMIN_EMAIL` | Conta que recebe o primeiro acesso administrativo quando ainda nao tem cadastro de permissoes |
| `TRACKER_HOST`, `TRACKER_PORT` | Endereco de escuta do Waitress; padrao `127.0.0.1:5000` |
| `TRACKER_COOKIE_SECURE` | `1` em producao HTTPS; `0` apenas para verificacao local por HTTP |

O arquivo usa linhas literais `CHAVE=valor`; aspas externas sao opcionais. Nao executa comandos nem expande variaveis. Variaveis ja definidas no processo prevalecem sobre o `.env`.

O login compartilhado por Device Code foi substituido pelo fluxo de autorizacao Web: cada navegador entra na propria conta. Cadastre um aplicativo Web no Microsoft Entra, de tenant unico, com a URL de retorno do servidor, e forneca a credencial apenas no `.env`. O codigo nao reutiliza tokens do computador antigo. Nao e necessario acesso ao SharePoint para persistir projetos.

## Executar na rede local

```powershell
.\.venv\Scripts\python.exe serve.py
```

Use o HTTPS da infraestrutura interna (IIS, Caddy ou outro proxy corporativo) encaminhando para o Waitress. A URL de retorno e configurada explicitamente e nao depende de cabecalhos enviados pelo navegador. Se o proxy estiver em outra maquina, ajuste `TRACKER_HOST` e a regra de acesso de acordo com a rede interna. O codigo nao instala servicos, altera firewall ou configura certificados automaticamente.

O processo deve permanecer em execucao na maquina servidora. Para operacao permanente, configure o gerenciador de servicos utilizado pela empresa. O endpoint `/health` confirma que a aplicacao responde e consegue abrir o banco.

O SQLite fica exclusivamente no disco do servidor. Os navegadores nunca abrem o arquivo do banco. Transacoes `BEGIN IMMEDIATE` protegem cada operacao de leitura/alteracao/gravacao, inclusive quando existem duas instancias na mesma maquina. O sistema suporta varios usuarios, mas apenas um escritor por vez; nao e uma arquitetura de servidores distribuidos.

## Migrar os arquivos existentes

Antes da troca, pare a versao antiga e preserve uma copia dos JSON e das configuracoes. No servidor novo, configure a pasta de dados e a chave de sessao. Importe antes de permitir o primeiro login; o destino deve estar vazio.

```powershell
# Simular: apenas leitura, sem importar nem alterar os arquivos originais
.\.venv\Scripts\python.exe -m flask --app app:create_app import-json --source "_legado"

# Aplicar no banco novo somente apos conferir os totais
.\.venv\Scripts\python.exe -m flask --app app:create_app import-json --source "_legado" --apply
```

Os dados do Tracker antigo (`kit/`, `seeds/`, `config.json` e `tracker_*_data.json`) ficam na pasta `_legado`, fora do Git. A importacao combina os arquivos por `_modified_at`, prioriza `kit/` sobre arquivos de mesmo nome na raiz e respeita `_deleted`, inclusive exclusoes de filhos de projetos, mapas e ciclos. Tambem importa usuarios dos seeds `USR_`, snapshots legados e os papeis/permissoes de `config.json`. Tokens, `config.py`, chaves e caminhos do SharePoint nao sao importados. Configuracoes criptografadas antigas (`tracker_config.json`) nao sao fonte de permissao neste modelo; confira se os acessos estao no `config.json` antes da migracao.

Sem `--apply`, nada e importado. Com `--apply`, todas as alteracoes acontecem numa unica transacao e uma segunda importacao e recusada. O programa nao faz migracao automatica ao iniciar. Os dados reais desta maquina nao foram migrados pela refatoracao.

## Usuarios, snapshots e recuperacao

Os papeis e acessos ficam no banco. Administradores podem alterar papeis; os acessos por projeto continuam valendo no servidor (rota `/api/project-permissions`), mas nao ha mais tela para edita-los. Nenhuma alteracao pode remover o ultimo administrador. O rebaixamento de um usuario vale na proxima requisicao. Sessoes de navegadores diferentes nao compartilham identidade ou logout. Cookies carregam apenas um identificador aleatorio; o estado da sessao fica no servidor, tem expiracao e as escritas exigem token CSRF.

Os snapshots da interface preservam o estado dos quadros no banco. Restaurar um snapshot cria uma copia automatica do estado anterior e preserva usuarios e permissoes atuais. Snapshots nao substituem um backup externo do banco.

```powershell
.\.venv\Scripts\python.exe -m flask --app app:create_app backup-db --output "CAMINHO_DE_UM_NOVO_BACKUP.sqlite3"
```

O comando usa a API de backup do SQLite e recusa sobrescrever um arquivo existente. Para recuperar uma falha completa, pare o servidor, preserve o banco atual e seus arquivos auxiliares, restaure um backup consistente na pasta de dados e reinicie. Preserve tambem o `.env` em local seguro. Exportacoes PowerPoint ficam em `exports/` e devem ser copiadas separadamente se precisarem ser preservadas. Copie apenas backups concluidos para o OneDrive; nunca coloque o banco ativo la.

O backup pode conter dados pessoais. `.env`, bancos, tokens, exportacoes e JSON de analistas devem permanecer fora do Git.

## Validar e distribuir

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest
Get-ChildItem static\js\*.js | ForEach-Object { node --check $_.FullName }
build.bat
```

`build.bat` monta `dist/tracker-server.zip` com os fontes necessarios. O pacote nao inclui `.env`, banco, tokens ou dados dos usuarios. Instale as dependencias no servidor e configure o `.env` localmente. Os usuarios precisam apenas do navegador. As configuracoes locais antigas foram preservadas para permitir retorno a versao anterior, mas o servidor novo usa `.env`.

Referencias oficiais: [Flask com Waitress](https://flask.palletsprojects.com/en/stable/deploying/waitress/), [login Web com MSAL](https://learn.microsoft.com/en-us/entra/msal/python/getting-started/acquiring-tokens), [SQLite WAL e disco local](https://www.sqlite.org/wal.html).
