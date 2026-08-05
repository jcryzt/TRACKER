# TRACKER v3

Sistema de gerenciamento de projetos e demandas para equipes de análise, com integração ao Microsoft SharePoint via OneDrive e autenticação Microsoft (MSAL Device Code Flow).

---

## Visão Geral

O TRACKER é uma aplicação web single-page (Flask + HTML/CSS/JS vanilla) que permite:

- Gerenciar projetos e demandas em visões **Kanban**, **Colunas** e **Fluxograma**
- Acompanhar um **Mapa estratégico** por projetos (quadro livre de cards)
- Registrar e consultar o **Recebimento de Bases** com status por entrega
- Controlar usuários com sistema de permissões em três níveis: `admin`, `lider`, `membro`
- Filtrar demandas por analista responsável com banner de contexto
- Cadastrar **Contatos** (solicitantes e fontes de informação)
- Sincronizar dados com o SharePoint via **OneDrive** (push/pull por analista)
- Manter um registro criptografado de analistas e cargos (`tracker_config.json`)

A autenticação é feita via **Microsoft Device Code Flow** (MSAL), sem necessidade de registrar um app próprio no Azure AD.

---

## Arquitetura de Dados (Multi-Seed)

Cada analista possui seu próprio arquivo de dados:

```
tracker_<nome>_data.json   ← dados locais de cada analista
tracker_config.json        ← registro de analistas e cargos (criptografado com Fernet)
```

O backend faz o merge de todos os `tracker_*_data.json` no carregamento, permitindo que cada analista visualize as demandas de todos. No entanto, **cada analista só pode modificar e fazer push do seu próprio arquivo**, exceto `admin` e `lider` que podem operar em todos.

Regras de sincronização com o SharePoint:
- `membro` → só faz push do próprio arquivo; não pode sobrescrever arquivos de outros
- `lider` e `admin` → podem fazer push de qualquer arquivo
- Push é bloqueado se a versão no SharePoint for mais recente que a local (`_modified_at`)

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
git clone https://github.com/seu-usuario/tracker.git
cd tracker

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
├── .gitignore
├── seeds/                 # Seeds legados (backup offline)
│   └── .gitkeep
├── static/                # Ativos estáticos (CSS, JS, ícones)
└── templates/
    ├── index.html         # SPA principal
    └── auth.html          # Tela de autenticação Device Code
```

Arquivos criados em tempo de execução (ignorados pelo Git):
```
tracker_<nome>_data.json   # dados por analista
tracker_config.json        # registro de analistas (criptografado)
ms_config.json             # config do cliente AAD
sp_config.json             # config do OneDrive local
.sp_token_cache.bin        # cache do token MSAL (DPAPI)
```

---

## Permissões

| Papel | Editar próprios itens | Editar itens alheios | Push próprio arquivo | Push arquivos alheios |
|---|---|---|---|---|
| `membro` | ✅ | ❌ | ✅ | ❌ |
| `lider` | ✅ | ✅ | ✅ | ✅ |
| `admin` | ✅ | ✅ | ✅ | ✅ |

---

## Sincronização com SharePoint

O TRACKER usa o OneDrive local como canal de sincronização:

- **Download** (`↓ Baixar do SP`): copia todos os `tracker_*_data.json` e `tracker_config.json` da pasta OneDrive para o diretório local do app
- **Upload** (`↑ Enviar ao SP`): copia o(s) arquivo(s) do diretório local para a pasta OneDrive; o OneDrive sincroniza com o SharePoint automaticamente
- A versão mais recente sempre vence (campo `_modified_at` em ISO 8601 UTC)

---

## Segurança

- O token de acesso Microsoft é armazenado em `.sp_token_cache.bin`, criptografado com **DPAPI** (vinculado ao usuário e máquina Windows)
- `tracker_config.json` é criptografado com **Fernet** (AES-128 + HMAC-SHA256, derivação de chave via PBKDF2)
- Nenhuma credencial é armazenada em texto plano
- `config.py`, `tracker_*_data.json`, `tracker_config.json` e `.sp_token_cache.bin` estão no `.gitignore`

---

## Dependências

| Pacote | Uso |
|---|---|
| `flask` | Framework web |
| `flask-limiter` | Rate limiting |
| `msal` | Autenticação Microsoft (Device Code Flow) |
| `requests` | Microsoft Graph API |
| `python-pptx` | Geração de apresentações PowerPoint |
| `cryptography` | Criptografia Fernet para `tracker_config.json` |

---

