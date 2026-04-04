<p align="center">
  <img src="https://img.shields.io/badge/license-GPLv3-blue.svg" alt="License: GPL v3">
  <img src="https://img.shields.io/badge/roundcube-1.6.x-green.svg" alt="Roundcube 1.6.x">
  <img src="https://img.shields.io/badge/php-8.0%2B-8892BF.svg" alt="PHP 8.0+">
</p>

<h1 align="center">CalunatyMail Plus</h1>

<p align="center">
  <strong>Gmail-like productivity features for Roundcube Webmail</strong><br>
  Snooze emails, schedule sending, and undo sent messages — all from your self-hosted inbox.
</p>

---

## Screenshots

> Screenshots coming soon. The plugin uses Roundcube's Elastic theme and integrates seamlessly with the existing UI.

<!--
<p align="center">
  <img src="docs/screenshots/snooze.png" width="45%" alt="Snooze feature">
  <img src="docs/screenshots/schedule.png" width="45%" alt="Schedule Send feature">
</p>
-->

---

## Features

### 💤 Snooze

Postpone emails and they come back to your inbox at the right time. Snoozed messages are moved to a dedicated **Snoozed** folder and automatically restored when the timer expires.

- Quick options: Tomorrow 8 AM, Next Monday 8 AM
- Custom date and time picker
- Visual confirmation with scheduled return date

### 📅 Schedule Send

Write now, send later. Pick the exact date and time for your email to be sent.

- Compose your email normally, then click **Schedule Send** instead of Send
- Auto-saves draft data before scheduling — no manual save required
- Quick options or custom date/time picker
- Confirmation notification with the scheduled date

### ↩️ Undo Send

Changed your mind? Cancel sending within a configurable countdown window.

- Floating notification bar with countdown timer and progress indicator
- Click **Undo** to cancel and reopen the message in compose
- Configurable delay (default: 10 seconds)
- Message is only delivered after the countdown expires

### 📁 Smart Folders

Keep track of everything with automatically managed IMAP folders.

- **Snoozed** — Messages waiting to return to your inbox
- **Scheduled** — Emails waiting to be sent at their scheduled time
- Folders are created and subscribed automatically on first use

---

## Requirements

| Requirement | Version |
|-------------|---------|
| Roundcube   | 1.6.x or higher |
| PHP         | 8.0+ |
| Database    | MariaDB 10.3+ or MySQL 5.7+ |
| IMAP Server | Any server with folder support (Dovecot recommended) |

For cron-based features (snooze restore and scheduled send), a **Dovecot master user** is required. See [Cron Setup](#cron-setup).

---

## Installation

### 1. Download

```bash
cd /var/www/html/roundcube/plugins
git clone https://github.com/calunaty/calunaty_plus.git
```

Or download and extract the ZIP archive into your `plugins/` directory.

### 2. Initialize the database

```bash
mysql -u roundcube_user -p roundcube_db < plugins/calunaty_plus/SQL/mysql.initial.sql
```

This creates two tables: `calunaty_snoozed` and `calunaty_scheduled`.

### 3. Activate the plugin

Edit your Roundcube `config/config.inc.php` and add the plugin to the plugins array:

```php
$config['plugins'] = [
    // ... your existing plugins ...
    'calunaty_plus',
];
```

### 4. Set up the cron job

```bash
crontab -e
```

Add the following line to run every minute:

```
* * * * * php /var/www/html/roundcube/plugins/calunaty_plus/calunaty_cron.php >> /var/log/calunaty_cron.log 2>&1
```

### 5. Fix permissions

```bash
chown -R www-data:www-data /var/www/html/roundcube/plugins/calunaty_plus/
chmod -R 755 /var/www/html/roundcube/plugins/calunaty_plus/
```

### 6. Restart your web server

```bash
systemctl restart apache2
```

---

## Configuration

All options are in `plugins/calunaty_plus/config.inc.php`:

```php
// Undo send countdown in seconds (default: 10)
$config['calunaty_undo_send_delay'] = 10;

// IMAP folder for snoozed messages (default: 'Snoozed')
$config['calunaty_snooze_folder'] = 'Snoozed';

// IMAP folder for scheduled messages (default: 'Scheduled')
$config['calunaty_schedule_folder'] = 'Scheduled';

// Enable/disable individual features
$config['calunaty_enable_snooze'] = true;
$config['calunaty_enable_schedule'] = true;
$config['calunaty_enable_undo_send'] = true;

// Dovecot master user for cron IMAP operations (see Cron Setup below)
$config['calunaty_imap_admin_user'] = '';
$config['calunaty_imap_admin_password'] = '';
```

| Option | Default | Description |
|--------|---------|-------------|
| `calunaty_undo_send_delay` | `10` | Seconds before the message is actually sent. The undo window. |
| `calunaty_snooze_folder` | `Snoozed` | IMAP folder where snoozed messages are stored. Created automatically. |
| `calunaty_schedule_folder` | `Scheduled` | IMAP folder where scheduled messages are stored. Created automatically. |
| `calunaty_enable_snooze` | `true` | Enable or disable the Snooze feature. |
| `calunaty_enable_schedule` | `true` | Enable or disable the Schedule Send feature. |
| `calunaty_enable_undo_send` | `true` | Enable or disable the Undo Send feature. |
| `calunaty_imap_admin_user` | `''` | Dovecot master username for cron IMAP access. |
| `calunaty_imap_admin_password` | `''` | Dovecot master password for cron IMAP access. |

---

## Cron Setup

The cron job processes two types of pending operations every minute:

1. **Snoozed emails** — Moves messages back to the original mailbox when the snooze timer expires
2. **Scheduled emails** — Sends messages via SMTP when the scheduled time arrives, then moves them from the Scheduled folder to Sent

### Dovecot Master User (Required for IMAP operations)

The cron runs without a user session, so it needs a way to access each user's IMAP mailbox. This is done through [Dovecot master user authentication](https://doc.dovecot.org/configuration_manual/authentication/master_users/).

**1. Create a master user in Dovecot:**

```bash
# /etc/dovecot/conf.d/auth-master.conf.ext
auth_master_user_separator = *

passdb {
  driver = passwd-file
  master = yes
  args = /etc/dovecot/master-users
}
```

```bash
# Create master user file
echo "calunaty_master:{PLAIN}your_secure_password_here" > /etc/dovecot/master-users
chmod 600 /etc/dovecot/master-users
chown dovecot:dovecot /etc/dovecot/master-users
```

**2. Configure the plugin:**

```php
$config['calunaty_imap_admin_user'] = 'calunaty_master';
$config['calunaty_imap_admin_password'] = 'your_secure_password_here';
```

**3. Restart Dovecot:**

```bash
systemctl restart dovecot
```

> **Note:** Without master user configuration, SMTP sending still works normally. Only IMAP folder operations (moving snoozed messages back, cleaning up the Scheduled folder, saving to Sent) require it.

---

## Localization

The plugin ships with Brazilian Portuguese (`pt_BR`) by default. To add a new language, create a file in `localization/` following the same structure as `pt_BR.inc`.

Currently available:
- `pt_BR` — Português (Brasil)

Contributions for other languages are welcome!

---

## Contributing

Contributions are welcome! Here's how:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/my-feature`
3. **Commit** your changes: `git commit -m 'Add my feature'`
4. **Push** to the branch: `git push origin feature/my-feature`
5. **Open** a Pull Request

### Reporting Issues

Found a bug or have a suggestion? [Open an issue](https://github.com/calunaty/calunaty_plus/issues) with as much detail as possible:

- Roundcube version
- PHP version
- Browser and OS
- Steps to reproduce

---

## Roadmap

### v1.1 (coming soon)

- [ ] Client-side email filters (move, mark as read, forward based on rules)
- [ ] Filter rules UI in Settings
- [ ] Rules run on login + every minute via cron

### Future

- [ ] CardDAV contacts integration
- [ ] Email labels / tags
- [ ] Read receipts
- [ ] Dark mode improvements
- [ ] Multi-language support (en_US, es_ES, fr_FR)
- [ ] Settings UI for per-user preferences

---

## License

This project is licensed under the **GNU General Public License v3.0** — see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  Made with ❤️ by <strong>Calunaty</strong> — <a href="https://www.calunaty.com.br">www.calunaty.com.br</a>
</p>
