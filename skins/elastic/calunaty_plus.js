/**
 * Calunaty Plus - Client-side JavaScript
 *
 * Handles: Snooze, Schedule Send, Undo Send
 */

if (window.rcmail) {
    rcmail.addEventListener('init', function() {

        // =====================================================================
        // Utility functions
        // =====================================================================

        function formatDatetimeLocal(date) {
            var pad = function(n) { return n < 10 ? '0' + n : n; };
            return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
                + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
        }

        /**
         * Sanitize a string for use in RFC822 headers.
         * Removes CR/LF to prevent header injection attacks.
         */
        function sanitizeHeader(value) {
            if (!value) return '';
            return String(value).replace(/[\r\n]+/g, ' ').replace(/\0/g, '');
        }

        /**
         * Escape HTML to prevent XSS when inserting into DOM.
         */
        function escapeHtml(text) {
            var div = document.createElement('div');
            div.appendChild(document.createTextNode(text));
            return div.innerHTML;
        }

        function calunaty_compute_date(type) {
            var d = new Date();
            if (type === 'tomorrow') {
                d.setDate(d.getDate() + 1);
                d.setHours(8, 0, 0, 0);
            } else if (type === 'next_week') {
                var day = d.getDay();
                var daysUntilMon = (day === 0) ? 1 : (8 - day);
                d.setDate(d.getDate() + daysUntilMon);
                d.setHours(8, 0, 0, 0);
            }
            return d.toISOString().slice(0, 19).replace('T', ' ');
        }

        // =====================================================================
        // SNOOZE
        // =====================================================================

        rcmail.register_command('plugin.calunaty_snooze', function() {
            var menu = $('#calunaty-snooze-menu');
            if (menu.is(':visible')) {
                menu.hide();
            } else {
                var btn = $('a.calunaty-snooze');
                if (btn.length) {
                    var offset = btn.offset();
                    menu.css({
                        top: offset.top + btn.outerHeight() + 2,
                        left: offset.left
                    }).show();
                }
                $('#calunaty-snooze-custom').hide();
                $('#calunaty-snooze-menu .menu').show();
            }
        }, false);

        // Enable snooze button when messages are selected
        if (rcmail.message_list) {
            rcmail.message_list.addEventListener('select', function(list) {
                rcmail.enable_command('plugin.calunaty_snooze', list.get_selection().length > 0);
            });
        }

        // Enable in message view
        if (rcmail.env.uid) {
            rcmail.enable_command('plugin.calunaty_snooze', true);
        }

        // Snooze option click handlers
        $(document).on('click', '.calunaty-snooze-option', function(e) {
            e.preventDefault();
            var type = $(this).data('snooze');

            if (type === 'custom') {
                $('#calunaty-snooze-menu .menu').hide();
                $('#calunaty-snooze-custom').show();

                var tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                tomorrow.setHours(8, 0, 0, 0);
                $('#calunaty-snooze-datetime').val(formatDatetimeLocal(tomorrow));
                return;
            }

            var wake_at = calunaty_compute_date(type);
            calunaty_do_snooze(wake_at);
        });

        // Snooze confirm custom date
        $(document).on('click', '#calunaty-snooze-confirm', function() {
            var val = $('#calunaty-snooze-datetime').val();
            if (!val) return;
            calunaty_do_snooze(val.replace('T', ' '));
        });

        // Snooze cancel
        $(document).on('click', '#calunaty-snooze-cancel', function() {
            $('#calunaty-snooze-menu').hide();
        });

        // Close menus on outside click
        $(document).on('click', function(e) {
            if (!$(e.target).closest('#calunaty-snooze-menu, a.calunaty-snooze').length) {
                $('#calunaty-snooze-menu').hide();
            }
            if (!$(e.target).closest('#calunaty-schedule-menu, #calunaty-schedule-btn').length) {
                $('#calunaty-schedule-menu').hide();
            }
        });

        // Snooze done callback - show notification with date/time
        rcmail.addEventListener('plugin.calunaty_snooze_done', function(data) {
            $('#calunaty-snooze-menu').hide();

            // data.wake_at_display comes from server (already formatted d/m/Y H:i)
            var displayDate = escapeHtml(data.wake_at_display || '');
            rcmail.display_message(
                rcmail.get_label('calunaty_plus.snoozed_success_date') + displayDate,
                'confirmation'
            );

            // Remove message from list or go back
            if (rcmail.message_list && data.uid) {
                rcmail.message_list.remove_row(data.uid);
            }
            if (rcmail.env.action === 'show') {
                rcmail.command('list', '', rcmail.gui_objects.messagelist);
            }
        });

        function calunaty_do_snooze(wake_at) {
            var uid = rcmail.env.uid || (rcmail.message_list ? rcmail.message_list.get_selection().join(',') : '');
            if (!uid) return;

            rcmail.http_post('plugin.calunaty_snooze', {
                _uid: uid,
                _mbox: rcmail.env.mailbox,
                _wake_at: wake_at
            }, rcmail.set_busy(true, 'loading'));
        }

        // =====================================================================
        // SCHEDULE SEND
        // =====================================================================

        // Move schedule button next to send button in compose
        if (rcmail.env.action === 'compose') {
            setTimeout(function() {
                var wrapper = $('#calunaty-schedule-wrapper');
                var sendBtn = $('button.send, .button.send, [command="send"]').first().parent();
                if (sendBtn.length && wrapper.length) {
                    wrapper.detach().insertAfter(sendBtn);
                    wrapper.show();
                }
            }, 300);
        }

        // Toggle schedule menu
        $(document).on('click', '#calunaty-schedule-btn', function(e) {
            e.stopPropagation();
            var menu = $('#calunaty-schedule-menu');
            if (menu.is(':visible')) {
                menu.hide();
            } else {
                menu.css({
                    bottom: '100%',
                    left: 0,
                    marginBottom: '4px'
                }).show();
                $('#calunaty-schedule-custom').hide();
                $('#calunaty-schedule-menu .menu').show();
            }
        });

        // Schedule option click
        $(document).on('click', '.calunaty-schedule-option', function(e) {
            e.preventDefault();
            var type = $(this).data('schedule');

            if (type === 'custom') {
                $('#calunaty-schedule-menu .menu').hide();
                $('#calunaty-schedule-custom').show();

                var tomorrow = new Date();
                tomorrow.setDate(tomorrow.getDate() + 1);
                tomorrow.setHours(8, 0, 0, 0);
                $('#calunaty-schedule-datetime').val(formatDatetimeLocal(tomorrow));
                return;
            }

            var send_at = calunaty_compute_date(type);
            calunaty_do_schedule(send_at);
        });

        // Schedule confirm custom date
        $(document).on('click', '#calunaty-schedule-confirm', function() {
            var val = $('#calunaty-schedule-datetime').val();
            if (!val) return;
            calunaty_do_schedule(val.replace('T', ' '));
        });

        $(document).on('click', '#calunaty-schedule-cancel', function() {
            $('#calunaty-schedule-menu').hide();
        });

        // Schedule done callback - show notification with date/time
        rcmail.addEventListener('plugin.calunaty_schedule_done', function(data) {
            $('#calunaty-schedule-menu').hide();

            var displayDate = escapeHtml(data.send_at_display || '');
            rcmail.display_message(
                rcmail.get_label('calunaty_plus.scheduled_success_date') + displayDate,
                'confirmation'
            );

            // Close compose window after a short delay
            setTimeout(function() {
                if (rcmail.env.extwin) {
                    window.close();
                } else {
                    rcmail.command('list', '', rcmail.gui_objects.messagelist);
                }
            }, 1500);
        });

        function calunaty_do_schedule(send_at) {
            if (!rcmail.env.action || rcmail.env.action !== 'compose') return;

            // Collect compose form data
            var subject = $('[name="_subject"]').val() || '';
            var to = $('[name="_to"]').val() || '';
            var cc = $('[name="_cc"]').val() || '';
            var bcc = $('[name="_bcc"]').val() || '';
            var body = '';

            if (rcmail.editor && rcmail.editor.get_content) {
                body = rcmail.editor.get_content();
            } else {
                body = $('[name="_message"]').val() || '';
            }

            var from = $('[name="_from"]').val() || rcmail.env.sender || '';
            var recipients = [to, cc, bcc].filter(function(v) { return v; }).join(',');

            if (!to) {
                rcmail.display_message(
                    rcmail.get_label('calunaty_plus.schedule_no_recipient'),
                    'error'
                );
                return;
            }

            if (!subject && !body) {
                rcmail.display_message(
                    rcmail.get_label('calunaty_plus.schedule_no_content'),
                    'error'
                );
                return;
            }

            // Sanitize headers to prevent CRLF injection
            var safeFrom    = sanitizeHeader(from);
            var safeTo      = sanitizeHeader(to);
            var safeCc      = sanitizeHeader(cc);
            var safeBcc     = sanitizeHeader(bcc);
            var safeSubject = sanitizeHeader(subject);

            // Build RFC822 message with sanitized headers
            var raw = 'From: ' + safeFrom + '\r\n'
                + 'To: ' + safeTo + '\r\n'
                + (safeCc ? 'Cc: ' + safeCc + '\r\n' : '')
                + (safeBcc ? 'Bcc: ' + safeBcc + '\r\n' : '')
                + 'Subject: ' + safeSubject + '\r\n'
                + 'MIME-Version: 1.0\r\n'
                + 'Content-Type: text/html; charset=UTF-8\r\n'
                + 'Content-Transfer-Encoding: 8bit\r\n'
                + '\r\n'
                + body;

            var lock = rcmail.set_busy(true, 'loading');

            rcmail.http_post('plugin.calunaty_schedule', {
                _send_at: send_at,
                _raw_message: raw,
                _sender: safeFrom,
                _recipients: sanitizeHeader(recipients),
                _subject: safeSubject
            }, lock);
        }

        // =====================================================================
        // UNDO SEND
        // =====================================================================

        var undoTimer = null;
        var undoCountdown = null;

        rcmail.addEventListener('plugin.calunaty_undo_show', function(data) {
            // Remove any existing undo bar and clear timers
            clearTimeout(undoTimer);
            clearInterval(undoCountdown);
            $('#calunaty-undo-bar').remove();

            var delay = rcmail.env.calunaty_undo_delay || 10;
            var remaining = delay;

            // Build undo bar using text nodes (not innerHTML) for safety
            var bar = $('<div id="calunaty-undo-bar"></div>');
            var textSpan = $('<span class="undo-text"></span>').text(
                rcmail.get_label('calunaty_plus.message_sent_undo') || 'Mensagem enviada.'
            );
            var timerSpan = $('<span class="undo-timer"></span>').text(remaining + 's');
            var undoBtn = $('<button class="undo-btn"></button>').text(
                rcmail.get_label('calunaty_plus.undo') || 'Desfazer'
            );
            var progress = $('<div class="undo-progress" style="width:100%"></div>');

            bar.append(textSpan, timerSpan, undoBtn, progress);
            $('body').append(bar);

            // Force reflow then animate
            bar[0].offsetHeight;
            setTimeout(function() {
                progress.css({
                    width: '0%',
                    transitionDuration: delay + 's'
                });
            }, 50);

            // Countdown timer
            undoCountdown = setInterval(function() {
                remaining--;
                timerSpan.text(remaining + 's');
                if (remaining <= 0) {
                    clearInterval(undoCountdown);
                }
            }, 1000);

            // Auto-confirm after delay
            undoTimer = setTimeout(function() {
                clearInterval(undoCountdown);
                calunaty_undo_confirm(data.undo_id);
            }, delay * 1000);

            // Undo button click
            undoBtn.on('click', function() {
                clearTimeout(undoTimer);
                clearInterval(undoCountdown);
                calunaty_undo_cancel(data.undo_id);
            });
        });

        function calunaty_undo_confirm(undo_id) {
            $('#calunaty-undo-bar').addClass('hiding');
            setTimeout(function() {
                $('#calunaty-undo-bar').remove();
            }, 400);

            rcmail.http_post('plugin.calunaty_undo_confirm', {
                _undo_id: undo_id
            });
        }

        function calunaty_undo_cancel(undo_id) {
            $('#calunaty-undo-bar').remove();

            rcmail.http_post('plugin.calunaty_undo_cancel', {
                _undo_id: undo_id
            });
        }

        // Callback when undo is cancelled by server - reopen compose
        rcmail.addEventListener('plugin.calunaty_undo_cancelled', function(data) {
            rcmail.display_message(
                rcmail.get_label('calunaty_plus.undo_sending') || 'Envio cancelado. Reabrindo mensagem...',
                'confirmation'
            );

            // Reopen compose with the original data
            setTimeout(function() {
                if (data && data.to) {
                    rcmail.command('compose', data.to);
                } else {
                    rcmail.command('compose', '', null, null);
                }
            }, 500);
        });

    }); // end rcmail.addEventListener('init')
} // end if window.rcmail
