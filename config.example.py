# ── TRACKER — Exemplo de Configuração ────────────────────────────────────────
# Copie este arquivo para config.py e preencha com os valores reais.
# NUNCA commite config.py no Git.

# ── Microsoft / Azure AD ──────────────────────────────────────────────────────
# Opção 1: app público do Office 365 (zero configuração no Azure AD)
AAD_CLIENT_ID = 'd3590ed6-52b3-4102-aeff-aad2292ab01c'
AAD_AUTHORITY = 'https://login.microsoftonline.com/common'
SCOPES        = ['https://graph.microsoft.com/Files.ReadWrite.All']

# Opção 2: app próprio registrado no Azure AD
# AAD_CLIENT_ID = 'seu-client-id-aqui'
# AAD_AUTHORITY = 'https://login.microsoftonline.com/seu-tenant-id'

# ── SharePoint ────────────────────────────────────────────────────────────────
SP_HOST   = 'seudominio.sharepoint.com'   # ex: contoso.sharepoint.com
SP_SITE   = 'NOME_DO_SITE'               # nome do site (sem /sites/)

# Caminho relativo à biblioteca de documentos padrão (Documentos Compartilhados).
# Dica: veja o parâmetro ?id= na URL do SharePoint quando estiver na pasta.
SP_FOLDER = 'CAMINHO/COMPLETO/ATE/SUA/PASTA'

# Subpasta dentro de SP_FOLDER usada como espelho do TRACKER.
# O app lê e escreve tracker_*_data.json e tracker_config.json nesta pasta.
SP_SEEDS  = 'seeds'   # subpasta legada de seeds (mantida para compatibilidade)

# ── OneDrive local ────────────────────────────────────────────────────────────
# Caminho local da pasta sincronizada pelo OneDrive com o SharePoint.
# O TRACKER usa esta pasta para push/pull dos arquivos de dados por analista.
# Deixe como '' para usar apenas a Graph API (mais lento, requer token ativo).
ONEDRIVE_PATH = r'C:\Users\SEU_USUARIO\OneDrive - EMPRESA\PASTA\TRACKER'

# ── Servidor ──────────────────────────────────────────────────────────────────
PORT = 5000
HOST = '127.0.0.1'
