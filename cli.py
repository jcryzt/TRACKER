"""Comandos de linha: backup consistente do banco SQLite."""
import click

import database


def register_commands(app):
    @app.cli.command('backup-db')
    @click.option('--output', required=True, type=click.Path(dir_okay=False))
    def backup_command(output):
        try:
            database.backup(output)
        except (ValueError, OSError, RuntimeError) as exc:
            raise click.ClickException(str(exc)) from exc
        click.echo('Backup concluído.')
