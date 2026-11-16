# TRACKER v4.1

## Estado atual e manutenção

- Além dos projetos e demandas, a versão atual inclui diagramas UML, mapas de processos, ciclos de rotina e exportação PowerPoint com Node.js (`pptxgenjs`). Para exportar, instale Node.js e execute `npm ci` na pasta do projeto; mantenha `gerar_ppt.js`, `package.json`, `package-lock.json` e `node_modules` ao lado do aplicativo distribuído.
- A fonte atual de papéis e permissões é **`config.json`**, em texto simples, no formato `usuarios`, com `papel`, `projetos_dono` e `projetos_acesso`. O arquivo `tracker_config.json` é legado. As referências a ele nas seções históricas abaixo descrevem o modelo anterior.
- A criptografia do arquivo legado exige `TRACKER_CONFIG_PASSPHRASE`, definida no `config.py` local ou no ambiente. A chave não acompanha o código publicado. Para ler arquivos já existentes, mantenha a chave local usada anteriormente. Gravar sem chave falha explicitamente.
- Um papel explícito de `membro` no `config.json` prevalece sobre papéis antigos dos arquivos de dados e dos seeds de login, inclusive no retorno de `/api/me`.
- Alterações de diagramas, versões e mapas exigem propriedade do registro, acesso ao projeto ou papel global de líder/admin. Criar ou mover um registro para um projeto também exige acesso ao destino. IDs e proprietários são imutáveis nas edições.
- Ciclos de rotina novos registram o criador como proprietário. Tarefas exigem acesso ao ciclo de destino. Registros legados sem proprietário ou projeto exigem líder/admin para manutenção. O modelo compartilhado de processo de rotina só pode ser alterado por líder/admin.
- Exclusões persistem em **`_deleted`**, dentro dos arquivos JSON por analista. O merge combina esses registros de remoção para impedir que cópias antigas, inclusive offline, restaurem itens apagados. A exclusão de projetos, mapas e ciclos também suprime seus filhos. Para recriar um registro removido, use um novo ID.
- Gravações JSON usam arquivo temporário e substituição atômica. Falhas geram erro na operação sem publicar dados não gravados no cache. As alterações HTTP são serializadas dentro de cada processo do Tracker para preservar requisições simultâneas.
- Distribua esta versão para todos os analistas: versões anteriores não interpretam `_deleted`. A sincronização entre computadores continua dependendo do envio e download dos arquivos pelo OneDrive/SharePoint.

Validação automatizada, sem usar a conta Microsoft ou o SharePoint reais:

```powershell
python -m pytest -q
```

Os testes utilizam diretórios temporários, autenticação simulada e arquivos de teste.

Sistema de gerenciamento de projetos e demandas para equipes de análise, com integração ao Microsoft SharePoint via OneDrive e autenticação Microsoft (MSAL Device Code Flow).

---

## Visão Geral

O TRACKER é uma aplicação web single-page (Flask + HTML/CSS/JS vanilla) que permite:

- Gerenciar projetos e demandas em visões **Kanban**, **Colunas** e **Fluxograma**
- Acompanhar um **Mapa estratégico** por projetos (quadro livre de cards)
- Registrar e consultar o **Recebimento de Bases** com status por entrega
- Controlar usuários com sistema de permissões em três níveis: `admin`, `lider`, `membro`
- Definir **donos e usuários autorizados por projeto** com controle granular de acesso
- Filtrar demandas por analista responsável com banner de contexto
- Cadastrar **Contatos** (solicitantes e fontes de informação)
- Sincronizar dados com o SharePoint via **OneDrive** (push/pull por analista)
- Manter um registro de analistas, cargos e permissões por projeto (`config.json`)

A autenticação é feita via **Microsoft Device Code Flow** (MSAL), sem necessidade de registrar um app próprio no Azure AD.

---

## Arquitetura de Dados (Multi-Seed)

Cada analista possui seu próprio arquivo de dados localizado em `kit/`:

```
kit/
├── tracker_<nome>_data.json   ← dados locais de cada analista
├── .sp_token_cache.bin        ← token MSAL criptografado (DPAPI)
config.json                    ← usuários, papéis e permissões por projeto
tracker_config.json            ← configuração criptografada legada
```

O backend faz o merge de todos os `tracker_*_data.json` no carregamento, ordenados por `_modified_at` descendente — o arquivo mais recente ganha no dedup por ID. Isso garante que edições de admins em itens de outros analistas sempre prevaleçam sobre versões antigas.

Regras de sincronização com o SharePoint:

- Push é bloqueado se a versão no SharePoint for mais recente que a local (`_modified_at`)
- Download não sobrescreve um arquivo local mais novo que o do SharePoint
- `membro` → só faz push do próprio arquivo
- `lider` e `admin` → podem fazer push de qualquer arquivo

---

## Permissões

### Papéis globais

| Papel | Editar próprios itens | Editar itens alheios | Push próprio arquivo | Push arquivos alheios |
|---|---|---|---|---|
| `membro` | ✅ | ❌ | ✅ | ❌ |
| `lider` | ✅ | ✅ | ✅ | ✅ |
| `admin` | ✅ | ✅ | ✅ | ✅ |

### Permissões por projeto

Cada projeto pode ter **donos** e **autorizados**, derivados dos campos `projetos_dono` e `projetos_acesso` de cada usuário no `config.json`.

| Papel no projeto | Editar itens do projeto | Editar configuração do projeto | Gerenciar acessos |
|---|---|---|---|
| `owners[]` | ✅ | ✅ | ✅ |
| `allowed[]` | ✅ | ❌ | ❌ |
| Sem acesso (membro) | ❌ | ❌ | ❌ |

Admins e líderes globais sempre têm acesso total, independente das permissões por projeto.

A aba **🔐 Acessos** na interface permite que donos de projeto adicionem e removam usuários autorizados sem precisar de intervenção de admin.

---

## Pré-requisitos

- Python 3.10+
- Conta Microsoft com acesso ao SharePoint da organização
- OneDrive instalado e sincronizado com a pasta do TRACKER
- Windows (o armazenamento seguro do token usa DPAPI — Windows Data Protection API)

---

## Instalação

```bash
# 1. Clone o repositório
git clone https://github.com/jcryzt/TRACKER.git
cd TRACKER

# 2. Crie o ambiente virtual
python -m venv .venv
.venv\Scripts\activate

# 3. Instale as dependências
pip install -r requirements.txt

# 4. Configure
cp config.example.py config.py
# Edite config.py com os valores do seu ambiente
```

---

## Configuração

Edite `config.py` (criado a partir de `config.example.py`):

| Variável | Descrição |
|---|---|
| `AAD_CLIENT_ID` | Client ID do app Azure AD (use o público do Office 365 ou registre o seu) |
| `AAD_AUTHORITY` | URL de autoridade (`common` para multi-tenant) |
| `SCOPES` | Escopos Microsoft Graph |
| `SP_HOST` | Domínio SharePoint (ex: `contoso.sharepoint.com`) |
| `SP_SITE` | Nome do site SharePoint |
| `SP_FOLDER` | Caminho da pasta raiz no SharePoint |
| `ONEDRIVE_PATH` | Caminho local da pasta sincronizada pelo OneDrive |
| `PORT` | Porta local do servidor (padrão: `5000`) |
| `HOST` | Host do servidor (padrão: `127.0.0.1`) |

> `config.py` está no `.gitignore` e **nunca deve ser commitado**.

Além do `config.py`, o app cria automaticamente dois arquivos no diretório de execução, que também **não devem ser commitados**:

- `ms_config.json` — client ID personalizado (opcional)
- `sp_config.json` — caminho local do OneDrive configurado via interface

---

## Uso

```bash
.venv\Scripts\activate
python app.py
```

O navegador abre automaticamente. No primeiro acesso, o sistema inicia o **Device Code Flow**:

1. Um código é exibido na tela
2. Acesse [microsoft.com/devicelogin](https://microsoft.com/devicelogin)
3. Digite o código e faça login com sua conta Microsoft
4. O sistema autentica e carrega os dados do SharePoint

---

## Estrutura do Projeto

```
tracker/
├── app.py                 # Backend Flask — rotas, auth, lógica, SharePoint
├── config.py              # Configuração local (NÃO commitado)
├── config.example.py      # Template de configuração
├── requirements.txt       # Dependências Python
├── tracker_uml.html       # Diagramas UML do sistema (SVG puro)
├── .gitignore
├── seeds/                 # Seeds legados (backup offline)
│   └── .gitkeep
├── static/                # Ativos estáticos (CSS, JS, ícones)
└── templates/
    ├── index.html         # SPA principal
    └── auth.html          # Tela de autenticação Device Code
```

Arquivos e pastas criados em tempo de execução (ignorados pelo Git):

```
kit/
├── tracker_<nome>_data.json   # dados por analista
└── .sp_token_cache.bin        # cache do token MSAL (DPAPI)
config.json                    # usuários e permissões atuais (texto simples)
tracker_config.json            # configuração criptografada legada
ms_config.json                 # config do cliente AAD
sp_config.json                 # config do OneDrive local
```

---

## Sincronização com SharePoint

O TRACKER usa o OneDrive local como canal de sincronização:

- **Download** (`↓ Baixar do SP`): copia os `tracker_*_data.json` para `kit/` e atualiza o `config.json` na raiz. Preserva arquivos locais mais novos e registros locais de remoção.
- **Upload** (`↑ Enviar ao SP`): copia os arquivos de `kit/` para a pasta OneDrive; o OneDrive sincroniza com o SharePoint automaticamente. Bloqueado se o SP tiver versão mais recente.
- **💾 Salvar local**: grava o estado atual em `kit/` sem subir ao SharePoint — útil para salvar antes de tentar o push.
- A versão mais recente sempre vence (campo `_modified_at` em ISO 8601 UTC)

---

## Segurança

- O token de acesso Microsoft é armazenado em `kit/.sp_token_cache.bin`, criptografado com **DPAPI** (vinculado ao usuário e máquina Windows)
- `config.json` armazena os papéis e permissões atuais em texto simples; restrinja a edição da pasta compartilhada aos responsáveis pela administração. O `tracker_config.json` legado usa Fernet.
- Nenhuma credencial é armazenada em texto plano
- `config.py`, `config.json`, `kit/`, `tracker_*_data.json`, `tracker_config.json` e `.sp_token_cache.bin` estão no `.gitignore`

---

## Dependências

| Pacote | Uso |
|---|---|
| `flask` | Framework web |
| `flask-limiter` | Rate limiting |
| `msal` | Autenticação Microsoft (Device Code Flow) |
| `requests` | Microsoft Graph API |
| Node.js + `pptxgenjs` | Geração de apresentações PowerPoint (`npm ci`) |
| `cryptography` | Criptografia Fernet para `tracker_config.json` |

---

## Changelog

### v3.1
- Permissões por projeto: `owners[]` e `allowed[]` por projeto no `tracker_config.json`
- Aba **🔐 Acessos** para gerenciar donos e autorizados por projeto
- Pasta `kit/` para seeds e token de login (criada automaticamente)
- Botão **💾 Salvar local** para salvar sem subir ao SharePoint
- Botões **🔓 Deslogar** (apaga token) e **⏻ Desligar** (encerra servidor) separados
- Fix: download não sobrescreve arquivo local mais novo
- Fix: merge por `_modified_at` garante que edições de admin prevaleçam
- Fix: `tracker_config.json` como fonte de autoridade de papéis (evita conflito de merge)
- Diagrama UML completo em `tracker_uml.html` (SVG puro, 5 abas)

### v3.0
- Reescrita completa com autenticação MSAL Device Code Flow
- Arquitetura multi-seed: arquivo JSON por analista
- Sincronização bidirecional via OneDrive/SharePoint
- Token MSAL criptografado com DPAPI
- `tracker_config.json` criptografado com Fernet
- Sistema de papéis: `admin`, `lider`, `membro`
- Suporte a PyInstaller para gerar `.exe`

### v2.0
- Aba Recebimento de Bases
- Comparador de Seeds (changelog automático)
- Ordenação manual no Kanban
- Auto-save de posições no Fluxograma
- Busca global em tempo real
- Data de prazo + alerta de atraso
- Estimativa de esforço (XS–XL)

### v1.3
- Campo sprint/semana
- Subtarefas (parent_id)
- Prioridade P1/P2/P3
- Objetivo e link no projeto
