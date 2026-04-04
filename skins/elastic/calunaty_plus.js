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

        // Toggle schedule menu — opens BELOW the button
        $(document).on('click', '#calunaty-schedule-btn', function(e) {
            e.stopPropagation();
            var menu = $('#calunaty-schedule-menu');
            if (menu.is(':visible')) {
                menu.hide();
            } else {
                menu.css({
                    top: '100%',
                    left: 0,
                    bottom: 'auto',
                    marginTop: '4px',
                    marginBottom: '0'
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

        // Schedule done callback - show notification and close compose
        rcmail.addEventListener('plugin.calunaty_schedule_done', function(data) {
            $('#calunaty-schedule-menu').hide();

            var displayDate = escapeHtml(data.send_at_display || '');
            rcmail.display_message(
                rcmail.get_label('calunaty_plus.scheduled_success_date') + displayDate,
                'confirmation'
            );

            // Ensure no "discard" prompt fires
            rcmail.env.is_sent = true;
            rcmail.env.compose_dirty = false;
            if (typeof rcmail.cmp_hash !== 'undefined') {
                rcmail.cmp_hash = rcmail.compose_field_hash();
            }
            $(window).off('beforeunload');
            window.onbeforeunload = null;

            // Close compose window
            setTimeout(function() {
                if (rcmail.env.extwin) {
                    window.close();
                } else {
                    rcmail.command('list', '', rcmail.gui_objects.messagelist);
                }
            }, 800);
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

            // Validate recipient
            if (!to) {
                rcmail.display_message(
                    rcmail.get_label('calunaty_plus.schedule_no_recipient'),
                    'error'
                );
                return;
            }

            // Validate subject
            if (!subject) {
                rcmail.display_message(
                    rcmail.get_label('calunaty_plus.schedule_no_subject'),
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

            // Mark compose as "sent" to prevent "Discard changes?" dialog
            rcmail.env.is_sent = true;
            if (rcmail.env.draft_id) {
                rcmail.env.draft_id = null;
            }
            // Remove beforeunload handler set by Roundcube compose
            $(window).off('beforeunload');
            window.onbeforeunload = null;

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

        // =====================================================================
        // ARCHIVE
        // =====================================================================

        rcmail.register_command('plugin.calunaty_archive', function() {
            var uids = '';
            if (rcmail.env.uid) {
                uids = rcmail.env.uid;
            } else if (rcmail.message_list) {
                uids = rcmail.message_list.get_selection().join(',');
            }
            if (!uids) return;

            var lock = rcmail.set_busy(true, 'loading');
            rcmail.http_post('plugin.calunaty_archive', {
                _uid: uids,
                _mbox: rcmail.env.mailbox
            }, lock);
        }, false);

        // Enable archive button when messages are selected
        if (rcmail.message_list) {
            rcmail.message_list.addEventListener('select', function(list) {
                rcmail.enable_command('plugin.calunaty_archive', list.get_selection().length > 0);
            });
        }

        // Enable in message view
        if (rcmail.env.uid) {
            rcmail.enable_command('plugin.calunaty_archive', true);
        }

        // Archive done callback
        rcmail.addEventListener('plugin.calunaty_archive_done', function(data) {
            rcmail.display_message(
                rcmail.get_label('calunaty_plus.archive_success'),
                'confirmation'
            );

            if (data.uids) {
                var uidList = String(data.uids).split(',');
                if (rcmail.message_list) {
                    for (var i = 0; i < uidList.length; i++) {
                        rcmail.message_list.remove_row(uidList[i]);
                    }
                    // Auto-select the first message so user can keep archiving
                    var first = rcmail.message_list.get_first_row();
                    if (first) {
                        rcmail.message_list.select(first);
                    }
                }
            }

            // If viewing a single message, advance to next or go back to list
            if (rcmail.env.action === 'show') {
                if (rcmail.env.next_uid) {
                    rcmail.command('show', rcmail.env.next_uid);
                } else {
                    rcmail.command('list', '', rcmail.gui_objects.messagelist);
                }
            }
        });

        // Keyboard shortcut: "A" for archive
        $(document).on('keydown', function(e) {
            // Only trigger if not typing in an input/textarea/contenteditable
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA'
                || e.target.isContentEditable) return;
            // Only "a" without modifiers
            if (e.key === 'a' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
                if (rcmail.commands['plugin.calunaty_archive']) {
                    e.preventDefault();
                    rcmail.command('plugin.calunaty_archive');
                }
            }
        });

        // =====================================================================
        // FILTERS
        // =====================================================================

        // --- Create Filter button in message toolbar ---
        rcmail.register_command('plugin.calunaty_create_filter', function() {
            // Get UID: from message view or from selected message in list
            var uid = rcmail.env.uid || (rcmail.message_list ? rcmail.message_list.get_single_selection() : null);
            if (!uid) return;

            rcmail.http_post('plugin.calunaty_filter_get_data', {
                _uid: uid,
                _mbox: rcmail.env.mailbox
            });
        }, false);

        // Enable filter button in message view
        if (rcmail.env.uid) {
            rcmail.enable_command('plugin.calunaty_create_filter', true);
        }

        // Enable/disable filter button based on message list selection
        if (rcmail.message_list) {
            rcmail.message_list.addEventListener('select', function(list) {
                var selected = list.get_single_selection();
                rcmail.enable_command('plugin.calunaty_create_filter', !!selected);
            });
        }

        // Receive message data and open modal
        rcmail.addEventListener('plugin.calunaty_filter_data_result', function(data) {
            calunaty_filter_open_modal({
                from: data.from || '',
                subject: data.subject || '',
                domain: data.domain || '',
                body: '',
                id: ''
            });
        });

        // Load folder list for the move-to dropdown
        function calunaty_filter_load_folders(selected) {
            rcmail.http_post('plugin.calunaty_filter_folders', {});
            rcmail._filter_folder_selected = selected || '';
        }

        rcmail.addEventListener('plugin.calunaty_filter_folders_result', function(data) {
            var sel = $('#calunaty-filter-move-folder');
            sel.empty();
            sel.append('<option value="">' + escapeHtml(rcmail.get_label('calunaty_plus.filter_select_folder') || 'Selecione...') + '</option>');
            if (data.folders) {
                for (var i = 0; i < data.folders.length; i++) {
                    var f = data.folders[i];
                    var opt = $('<option></option>').val(f).text(f);
                    if (rcmail._filter_folder_selected && f === rcmail._filter_folder_selected) {
                        opt.prop('selected', true);
                    }
                    sel.append(opt);
                }
            }
        });

        // Open filter modal with data
        function calunaty_filter_open_modal(data) {
            $('#calunaty-filter-id').val(data.id || '');
            $('#calunaty-filter-name').val(data.name || '');
            $('#calunaty-filter-from').val(data.from || '');
            $('#calunaty-filter-subject').val(data.subject || '');
            $('#calunaty-filter-domain').val(data.domain || '');
            $('#calunaty-filter-body').val(data.body || '');

            // Reset actions
            $('#calunaty-filter-act-move').prop('checked', !!data.action_move_to);
            $('#calunaty-filter-move-folder').toggle(!!data.action_move_to);
            $('#calunaty-filter-act-read').prop('checked', !!data.action_mark_read && data.action_mark_read !== '0');
            $('#calunaty-filter-act-archive').prop('checked', !!data.action_archive && data.action_archive !== '0');
            $('#calunaty-filter-act-trash').prop('checked', !!data.action_trash && data.action_trash !== '0');
            $('#calunaty-filter-act-forward').prop('checked', !!data.action_forward_to);
            $('#calunaty-filter-forward-to').val(data.action_forward_to || '').toggle(!!data.action_forward_to);

            calunaty_filter_load_folders(data.action_move_to || '');
            $('#calunaty-filter-overlay').fadeIn(200);
        }

        // Close modal
        function calunaty_filter_close_modal() {
            $('#calunaty-filter-overlay').fadeOut(200);
        }

        $(document).on('click', '#calunaty-filter-close, #calunaty-filter-cancel-btn', function() {
            calunaty_filter_close_modal();
        });

        // Toggle action fields
        $(document).on('change', '#calunaty-filter-act-move', function() {
            $('#calunaty-filter-move-folder').toggle(this.checked);
        });
        $(document).on('change', '#calunaty-filter-act-forward', function() {
            $('#calunaty-filter-forward-to').toggle(this.checked);
        });

        // Collect filter data from modal
        function calunaty_filter_collect() {
            return {
                _filter_id: $('#calunaty-filter-id').val() || '',
                _name: $('#calunaty-filter-name').val() || '',
                _from_contains: $('#calunaty-filter-from').val() || '',
                _subject_contains: $('#calunaty-filter-subject').val() || '',
                _domain_contains: $('#calunaty-filter-domain').val() || '',
                _body_contains: $('#calunaty-filter-body').val() || '',
                _action_move_to: $('#calunaty-filter-act-move').is(':checked') ? ($('#calunaty-filter-move-folder').val() || '') : '',
                _action_mark_read: $('#calunaty-filter-act-read').is(':checked') ? 1 : 0,
                _action_archive: $('#calunaty-filter-act-archive').is(':checked') ? 1 : 0,
                _action_trash: $('#calunaty-filter-act-trash').is(':checked') ? 1 : 0,
                _action_forward_to: $('#calunaty-filter-act-forward').is(':checked') ? ($('#calunaty-filter-forward-to').val() || '') : ''
            };
        }

        // Test filter
        $(document).on('click', '#calunaty-filter-test-btn', function() {
            var data = calunaty_filter_collect();
            if (!data._from_contains && !data._subject_contains && !data._domain_contains && !data._body_contains) {
                rcmail.display_message(rcmail.get_label('calunaty_plus.filter_no_criteria'), 'warning');
                return;
            }
            var lock = rcmail.set_busy(true, 'loading');
            rcmail.http_post('plugin.calunaty_filter_test', data, lock);
        });

        rcmail.addEventListener('plugin.calunaty_filter_test_result', function(data) {
            var msg = rcmail.get_label('calunaty_plus.filter_test_result') || '$n e-mail(s) seriam afetados.';
            msg = msg.replace('$n', data.count);
            rcmail.display_message(msg, 'notice');
        });

        // Save filter
        $(document).on('click', '#calunaty-filter-save-btn', function() {
            var data = calunaty_filter_collect();
            if (!data._from_contains && !data._subject_contains && !data._domain_contains && !data._body_contains) {
                rcmail.display_message(rcmail.get_label('calunaty_plus.filter_no_criteria'), 'warning');
                return;
            }
            var hasAction = data._action_move_to || data._action_mark_read || data._action_archive
                || data._action_trash || data._action_forward_to;
            if (!hasAction) {
                rcmail.display_message(rcmail.get_label('calunaty_plus.filter_no_action'), 'warning');
                return;
            }
            data._apply_now = 1;
            var lock = rcmail.set_busy(true, 'loading');
            rcmail.http_post('plugin.calunaty_filter_save', data, lock);
        });

        rcmail.addEventListener('plugin.calunaty_filter_saved', function(data) {
            calunaty_filter_close_modal();
            if (data.applied > 0) {
                var msg = rcmail.get_label('calunaty_plus.filter_applied') || 'Filtro aplicado em $n e-mail(s).';
                msg = msg.replace('$n', data.applied);
                rcmail.display_message(msg, 'confirmation');
                // Refresh message list to reflect moved/deleted messages
                if (rcmail.message_list) {
                    rcmail.command('list');
                }
            }
            // Reload filter list if on settings page
            if ($('#calunaty-filters-table').length) {
                calunaty_filter_load_list();
            }
        });

        // =====================================================================
        // FILTERS - Settings page
        // =====================================================================

        if ($('#calunaty-filters-settings').length) {
            calunaty_filter_load_list();
        }

        // New filter button in settings
        $(document).on('click', '#calunaty-filter-new-btn', function() {
            calunaty_filter_open_modal({});
        });

        function calunaty_filter_load_list() {
            rcmail.http_post('plugin.calunaty_filter_list', {});
        }

        rcmail.addEventListener('plugin.calunaty_filter_list_result', function(data) {
            var tbody = $('#calunaty-filters-table tbody');
            tbody.empty();

            if (!data.filters || data.filters.length === 0) {
                tbody.append('<tr><td colspan="4" style="text-align:center;padding:20px;color:#888;">'
                    + escapeHtml(rcmail.get_label('calunaty_plus.filter_settings_title'))
                    + ' — ' + escapeHtml(rcmail.get_label('calunaty_plus.filter_new'))
                    + '</td></tr>');
                return;
            }

            for (var i = 0; i < data.filters.length; i++) {
                var f = data.filters[i];
                var statusClass = f.active === '1' || f.active === 1 ? 'filter-active' : 'filter-inactive';
                var statusText = f.active === '1' || f.active === 1
                    ? rcmail.get_label('calunaty_plus.filter_active')
                    : rcmail.get_label('calunaty_plus.filter_inactive');

                var row = $('<tr></tr>').addClass(statusClass).attr('data-filter-id', f.id);
                row.append('<td>' + escapeHtml(f.name || f.from_contains || f.domain_contains || '—') + '</td>');
                row.append('<td>' + escapeHtml(f.from_contains || '') + '</td>');
                row.append('<td>' + escapeHtml(f.domain_contains || '') + '</td>');

                var actions = $('<td class="filter-actions"></td>');
                var toggleBtn = $('<button class="btn btn-xs btn-toggle" title="' + escapeHtml(statusText) + '"></button>')
                    .text(statusText).attr('data-id', f.id);
                var editBtn = $('<button class="btn btn-xs btn-edit"></button>')
                    .text(rcmail.get_label('calunaty_plus.filter_edit') || 'Editar').attr('data-id', f.id);
                var delBtn = $('<button class="btn btn-xs btn-delete"></button>')
                    .text(rcmail.get_label('calunaty_plus.filter_delete') || 'Excluir').attr('data-id', f.id);
                actions.append(toggleBtn, ' ', editBtn, ' ', delBtn);
                row.append(actions);
                tbody.append(row);
            }
        });

        // Toggle filter
        $(document).on('click', '.btn-toggle', function() {
            var id = $(this).data('id');
            rcmail.http_post('plugin.calunaty_filter_toggle', { _filter_id: id });
        });

        rcmail.addEventListener('plugin.calunaty_filter_toggled', function() {
            calunaty_filter_load_list();
        });

        // Edit filter
        $(document).on('click', '.btn-edit', function() {
            var id = $(this).data('id');
            rcmail.http_post('plugin.calunaty_filter_get', { _filter_id: id });
        });

        rcmail.addEventListener('plugin.calunaty_filter_get_result', function(data) {
            if (!data.filter) return;
            var f = data.filter;
            calunaty_filter_open_modal({
                id: f.id,
                name: f.name,
                from: f.from_contains,
                subject: f.subject_contains,
                domain: f.domain_contains,
                body: f.body_contains,
                action_move_to: f.action_move_to,
                action_mark_read: f.action_mark_read,
                action_archive: f.action_archive,
                action_trash: f.action_trash,
                action_forward_to: f.action_forward_to
            });
        });

        // Delete filter
        $(document).on('click', '.btn-delete', function() {
            var id = $(this).data('id');
            if (confirm(rcmail.get_label('calunaty_plus.filter_delete_confirm') || 'Excluir este filtro?')) {
                rcmail.http_post('plugin.calunaty_filter_delete', { _filter_id: id });
            }
        });

        rcmail.addEventListener('plugin.calunaty_filter_deleted', function() {
            calunaty_filter_load_list();
        });

        // Close filter overlay on outside click
        $(document).on('click', '#calunaty-filter-overlay', function(e) {
            if (e.target === this) {
                calunaty_filter_close_modal();
            }
        });

        // =====================================================================
        // INLINE ACTION BUTTONS ON MESSAGE LIST ROWS
        // =====================================================================

        if (rcmail.message_list && rcmail.env.action === '') {
            // Build the action buttons HTML once
            var rowActionsHtml = '<span class="calunaty-row-actions">';
            if (rcmail.env.calunaty_enable_archive !== false) {
                rowActionsHtml += '<button type="button" class="calunaty-row-btn btn-archive" title="'
                    + escapeHtml(rcmail.get_label('calunaty_plus.archive') || 'Arquivar') + '"></button>';
            }
            if (rcmail.env.calunaty_enable_snooze !== false) {
                rowActionsHtml += '<button type="button" class="calunaty-row-btn btn-snooze" title="'
                    + escapeHtml(rcmail.get_label('calunaty_plus.snooze') || 'Adiar') + '"></button>';
            }
            if (rcmail.env.calunaty_enable_filters !== false) {
                rowActionsHtml += '<button type="button" class="calunaty-row-btn btn-filter" title="'
                    + escapeHtml(rcmail.get_label('calunaty_plus.create_filter') || 'Criar filtro') + '"></button>';
            }
            rowActionsHtml += '<button type="button" class="calunaty-row-btn btn-trash" title="'
                + escapeHtml(rcmail.get_label('delete') || 'Excluir') + '"></button>';
            rowActionsHtml += '</span>';

            // Inject buttons into each message row
            rcmail.addEventListener('insertrow', function(evt) {
                var row = evt.row;
                if (!row || !row.obj) return;
                var $subj = $(row.obj).find('td.subject');
                if ($subj.length && !$subj.find('.calunaty-row-actions').length) {
                    $subj.append(rowActionsHtml);
                }
            });

            // Also inject into existing rows already rendered
            $('#messagelist tbody tr').each(function() {
                var $subj = $(this).find('td.subject');
                if ($subj.length && !$subj.find('.calunaty-row-actions').length) {
                    $subj.append(rowActionsHtml);
                }
            });

            // Handle inline button clicks
            $(document).on('click', '.calunaty-row-btn', function(e) {
                e.stopPropagation();
                e.preventDefault();

                var $row = $(this).closest('tr');
                var uid = $row.attr('id') ? $row.attr('id').replace('rcmrow', '') : '';
                if (!uid) return;

                // Select this row so commands work with it
                rcmail.message_list.select(uid);

                if ($(this).hasClass('btn-archive')) {
                    rcmail.command('plugin.calunaty_archive');
                } else if ($(this).hasClass('btn-snooze')) {
                    // Open snooze menu positioned near this button
                    var menu = $('#calunaty-snooze-menu');
                    var btnOffset = $(this).offset();
                    menu.css({
                        top: btnOffset.top + $(this).outerHeight() + 2,
                        left: btnOffset.left - menu.outerWidth() + $(this).outerWidth()
                    }).toggle();
                    $('#calunaty-snooze-custom').hide();
                    $('#calunaty-snooze-menu .menu').show();
                } else if ($(this).hasClass('btn-filter')) {
                    rcmail.command('plugin.calunaty_create_filter');
                } else if ($(this).hasClass('btn-trash')) {
                    rcmail.command('delete');
                }
            });
        }

    }); // end rcmail.addEventListener('init')
} // end if window.rcmail
