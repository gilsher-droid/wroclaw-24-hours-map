"""Build customer delivery mail from the original request. No network or sending.

CLI: pipe a private JSON envelope {request, access} through stdin. Output contains
credentials for the authorized sender only. Never log it or save it publicly.
"""
import hashlib
import html
import json
import re
import sys
from urllib.parse import urlsplit

COPY = {
    'he': {
        'subject': 'המפה האישית שלך לוורוצלב',
        'intro': 'המפה האישית שלך מוכנה. פרטי הכניסה מופיעים בהמשך.',
        'link': 'כניסה למפה:', 'username': 'שם משתמש:',
        'password': 'סיסמה זמנית:',
        'instructions': 'בכניסה הראשונה יש להזין את הסיסמה הזמנית, ולאחר מכן לבחור קוד אישי בן ארבע ספרות ולאשר אותו.',
        'privacy': 'המפה אישית. אין להעביר את פרטי הכניסה לאחרים.',
        'reference': 'מספר הבקשה:',
    },
    'en': {
        'subject': 'Your personal Wrocław map',
        'intro': 'Your personal map is ready. Your login details are below.',
        'link': 'Open your map:', 'username': 'Username:',
        'password': 'Temporary password:',
        'instructions': 'On your first visit, enter the temporary password, then choose and confirm a personal four-digit code.',
        'privacy': 'This map is private. Do not share your login details.',
        'reference': 'Request reference:',
    },
    'de': {
        'subject': 'Ihre persönliche Breslau-Karte',
        'intro': 'Ihre persönliche Karte ist fertig. Ihre Zugangsdaten finden Sie unten.',
        'link': 'Karte öffnen:', 'username': 'Benutzername:',
        'password': 'Vorläufiges Passwort:',
        'instructions': 'Geben Sie bei der ersten Anmeldung das vorläufige Passwort ein. Wählen und bestätigen Sie anschließend einen persönlichen vierstelligen Code.',
        'privacy': 'Diese Karte ist privat. Geben Sie Ihre Zugangsdaten nicht weiter.',
        'reference': 'Anfragenummer:',
    },
    'cs': {
        'subject': 'Vaše osobní mapa Vratislavi',
        'intro': 'Vaše osobní mapa je připravena. Přihlašovací údaje najdete níže.',
        'link': 'Otevřít mapu:', 'username': 'Uživatelské jméno:',
        'password': 'Dočasné heslo:',
        'instructions': 'Při prvním přihlášení zadejte dočasné heslo. Poté si zvolte a potvrďte osobní čtyřmístný kód.',
        'privacy': 'Tato mapa je soukromá. Své přihlašovací údaje nesdílejte.',
        'reference': 'Číslo žádosti:',
    },
    'pl': {
        'subject': 'Twoja osobista mapa Wrocławia',
        'intro': 'Twoja osobista mapa jest gotowa. Dane do logowania znajdziesz poniżej.',
        'link': 'Otwórz mapę:', 'username': 'Nazwa użytkownika:',
        'password': 'Hasło tymczasowe:',
        'instructions': 'Przy pierwszym logowaniu wpisz hasło tymczasowe. Następnie wybierz i potwierdź własny czterocyfrowy kod.',
        'privacy': 'Ta mapa jest prywatna. Nie udostępniaj danych do logowania.',
        'reference': 'Numer zgłoszenia:',
    },
}


def single_line(value):
    if not isinstance(value, str) or not value or any(ord(c) < 32 for c in value):
        raise ValueError('A required delivery field is missing or invalid')
    return value


def request_context(request):
    details = request.get('details', {})
    language = details.get('language')
    if language not in COPY:
        raise ValueError('Missing or unsupported request language. Resolve before delivery; never default to Hebrew.')
    reference = request.get('reference', '')
    if not re.fullmatch(r'WL-[A-Z0-9]{12}', reference):
        raise ValueError('Invalid request reference')
    recipient = single_line(details.get('email'))
    if not re.fullmatch(r'[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+', recipient):
        raise ValueError('Invalid customer email')
    return {'language': language, 'reference': reference, 'recipient': recipient}


def build_delivery_email(request, access, *, _server_approved=False):
    if request.get('approvalRequired') and not _server_approved:
        raise ValueError('Verify owner approval from protected server storage before delivery')
    context = request_context(request)
    language = context['language']
    text = dict(COPY[language])
    if access.get('codeMode') == 'issued-four-digit':
        issued = {'he': ('קוד כניסה:', 'אפשר להיכנס ישירות עם קוד הכניסה האישי שנשלח אליך.'), 'en': ('Access code:', 'Use your personal access code to open your map directly.'), 'pl': ('Kod dostępu:', 'Użyj swojego osobistego kodu dostępu, aby od razu otworzyć mapę.'), 'de': ('Zugangscode:', 'Mit deinem persönlichen Zugangscode kannst du deine Karte direkt öffnen.'), 'cs': ('Přístupový kód:', 'Použijte svůj osobní přístupový kód k přímému otevření mapy.')}
        text['password'], text['instructions'] = issued[language]
    username = single_line(access.get('username'))
    password = single_line(access.get('accessCode') or access.get('temporaryPassword'))
    url = single_line(access.get('loginUrl'))
    parsed = urlsplit(url)
    if (parsed.scheme != 'https' or parsed.netloc != 'api.wroc-love.com'
            or parsed.path != '/personal-trips/' or parsed.query or parsed.fragment):
        raise ValueError('Use only the verified HTTPS login URL without credentials or tracking parameters')
    # The original request language is part of the sign-in URL from the first page.
    url = 'https://api.wroc-love.com/personal-trips/?lang=' + language
    # Keep Hebrew labels, Latin-script credentials and URLs apart; references stay internal.
    lines = [text['intro'], '', text['link'], url, '', text['username'], username,
             '', text['password'], password, '', text['instructions'], '',
             text['privacy']]
    direction = 'rtl' if language == 'he' else 'ltr'
    paragraphs = []
    for index, line in enumerate(lines):
        if not line:
            continue
        content = html.escape(line)
        item_direction = 'ltr' if index in (3, 6, 9, 16) else direction
        if index == 3:
            content = '<a href="' + html.escape(url, quote=True) + '">' + content + '</a>'
        paragraphs.append('<p dir="' + item_direction + '">' + content + '</p>')
    key = hashlib.sha256((context['reference'] + '|' + context['recipient'].lower()
                          + '|initial-map-delivery').encode()).hexdigest()
    return {**context, 'sender': 'giles@wroc-love.com', 'senderName': 'WROC-LOVE', 'subject': text['subject'], 'body': '\n'.join(lines),
            'html': '<!doctype html><html lang="' + language + '" dir="' + direction
                    + '"><meta charset="utf-8"><body>' + ''.join(paragraphs) + '</body></html>',
            'deliveryKey': key}


if __name__ == '__main__':
    try:
        envelope = json.load(sys.stdin)
        request = envelope['request']
        verified = False
        if request.get('approvalRequired'):
            # Browser JSON, an approval flag or a copied receipt cannot authorize delivery.
            # Run this mode on the host with the protected request queue available.
            import pathlib, subprocess
            if len(sys.argv) != 3 or sys.argv[1] != '--private-dir':
                raise ValueError('Protected server verification required')
            private = pathlib.Path(sys.argv[2]).resolve()
            reference = single_line(request.get('reference'))
            guard = pathlib.Path(__file__).with_name('request-approval.php')
            checked = subprocess.run(['php', str(guard), 'check', str(private), reference, 'delivery'], capture_output=True)
            if checked.returncode != 0:
                raise ValueError('Owner approval required')
            matches = [json.loads(p.read_text()) for p in (private.parent / 'trip-requests-private' / 'requests').glob('*.json')]
            request = next(r for r in matches if r.get('reference') == reference)
            verified = True
        result = build_delivery_email(request, envelope['access'], _server_approved=verified)
        json.dump(result, sys.stdout, ensure_ascii=False)
    except (ValueError, KeyError, TypeError, AttributeError, OSError, StopIteration):
        # Do not echo input, credentials, email addresses or parser source excerpts.
        print('Cannot prepare delivery email: check request language, reference and access fields.', file=sys.stderr)
        sys.exit(1)
