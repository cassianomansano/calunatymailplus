# Changelog

All notable changes to CalunatyMail Plus will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-04-04

### Added

- **Email Filters**: create filter from any email with one click via toolbar button
- **Filter management page** in Settings → Filtros de E-mail
- **Filter actions**: move to folder, mark as read, archive, move to trash, forward to email
- **Test filter**: preview how many emails would be affected before saving
- **Auto-apply on login**: all active filters are applied to INBOX on login
- **Cron integration**: filters are applied every minute via existing cron job
- **Filter CRUD**: create, edit, toggle active/inactive, delete filters
- Database migration: `calunaty_filters` table (`SQL/mysql.filters.sql`)

## [1.0.0] - 2026-04-03

### Added

- **Snooze**: postpone emails to a specific date/time with quick options (Tomorrow, Next Monday) or custom picker
- **Schedule Send**: write now, send later — pick exact date and time for delivery
- **Undo Send**: 10-second cancel window after sending with countdown timer and progress bar
- **Smart Folders**: automatic "Snoozed" and "Scheduled" IMAP folders to track everything
- **Archive**: move emails to Arquivadas folder with keyboard shortcut (A)
- **pt_BR localization**: full Brazilian Portuguese translation
- **Cron job support**: background processing for snooze restore and scheduled send delivery
- **Dovecot master user**: IMAP authentication for cron operations
- **Security hardening**: input validation, CSRF, XSS, CRLF, IMAP injection protection
