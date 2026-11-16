# Copy this file to config.py and fill it in locally.
# Never commit config.py, tokens, encryption keys, or analyst data.

# Microsoft identity: supply your application's client ID and authority.
AAD_CLIENT_ID = ''
AAD_AUTHORITY = ''
# Select only the Microsoft Graph permissions required by your environment.
SCOPES = []

# Organization-specific SharePoint settings must remain in local config.py.
SP_HOST = ''
SP_SITE = ''
SP_FOLDER = ''
SP_SEEDS = 'seeds'

# Optional local synchronization directory. Leave empty for Graph API access.
ONEDRIVE_PATH = ''

# Optional encryption key for legacy configuration, or use the environment.
TRACKER_CONFIG_PASSPHRASE = ''

# Local development server.
PORT = 5000
HOST = '127.0.0.1'
