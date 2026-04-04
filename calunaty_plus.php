<?php

/**
 * Calunaty Plus - Roundcube Plugin
 *
 * Features: Snooze (adiar), Schedule Send (agendar envio), Undo Send (desfazer envio)
 *
 * @version 1.2.0
 * @license GNU GPLv3+
 * @requires Roundcube 1.6.x
 */
class calunaty_plus extends rcube_plugin
{
    public $task = 'mail|settings';

    private $rcmail;

    // Max undo entries per session to prevent session bloat
    private const MAX_UNDO_ENTRIES = 5;

    /**
     * Plugin initialization.
     */
    public function init()
    {
        $this->rcmail = rcmail::get_instance();

        $this->load_config();
        $this->add_texts('localization', true);

        if ($this->rcmail->task === 'mail') {
            // Include assets
            $this->include_stylesheet($this->local_skin_path() . '/calunaty_plus.css');
            $this->include_script($this->local_skin_path() . '/calunaty_plus.js');

            // --- SNOOZE ---
            if ($this->rcmail->config->get('calunaty_enable_snooze', true)) {
                if ($this->rcmail->action === '' || $this->rcmail->action === 'show') {
                    $this->add_button([
                        'type'       => 'link',
                        'label'      => 'calunaty_plus.snooze',
                        'command'    => 'plugin.calunaty_snooze',
                        'class'      => 'button calunaty-snooze disabled',
                        'classact'   => 'button calunaty-snooze',
                        'title'      => 'calunaty_plus.snooze_title',
                        'domain'     => $this->ID,
                        'innerclass' => 'inner',
                    ], 'toolbar');

                    $this->add_hook('render_page', [$this, 'render_snooze_menu']);
                }

                $this->register_action('plugin.calunaty_snooze', [$this, 'action_snooze']);

                // Ensure Adiados folder exists
                $this->ensure_folder($this->rcmail->config->get('calunaty_snooze_folder', 'Adiados'));
            }

            // --- SCHEDULE SEND ---
            if ($this->rcmail->config->get('calunaty_enable_schedule', true)) {
                if ($this->rcmail->action === 'compose') {
                    $this->add_hook('render_page', [$this, 'render_schedule_button']);
                }

                $this->register_action('plugin.calunaty_schedule', [$this, 'action_schedule']);

                // Ensure Agendados folder exists
                $this->ensure_folder($this->rcmail->config->get('calunaty_schedule_folder', 'Agendados'));
            }

            // --- ARCHIVE ---
            if ($this->rcmail->config->get('calunaty_enable_archive', true)) {
                if ($this->rcmail->action === '' || $this->rcmail->action === 'show') {
                    $this->add_button([
                        'type'       => 'link',
                        'label'      => 'calunaty_plus.archive',
                        'command'    => 'plugin.calunaty_archive',
                        'class'      => 'button calunaty-archive disabled',
                        'classact'   => 'button calunaty-archive',
                        'title'      => 'calunaty_plus.archive_title',
                        'domain'     => $this->ID,
                        'innerclass' => 'inner',
                    ], 'toolbar');
                }

                $this->register_action('plugin.calunaty_archive', [$this, 'action_archive']);

                // Ensure Arquivadas folder exists
                $this->ensure_folder($this->rcmail->config->get('calunaty_archive_folder', 'Arquivadas'));
            }

            // --- UNDO SEND ---
            if ($this->rcmail->config->get('calunaty_enable_undo_send', true)) {
                $this->add_hook('message_before_send', [$this, 'hook_before_send']);
                $this->register_action('plugin.calunaty_undo_confirm', [$this, 'action_undo_confirm']);
                $this->register_action('plugin.calunaty_undo_cancel', [$this, 'action_undo_cancel']);

                // Pass undo delay to JS
                $delay = intval($this->rcmail->config->get('calunaty_undo_send_delay', 10));
                $this->rcmail->output->set_env('calunaty_undo_delay', $delay);
            }
        }
    }

    /**
     * Ensure an IMAP folder exists, create and subscribe if not.
     */
    private function ensure_folder($folder)
    {
        if (empty($folder)) {
            return;
        }

        $storage = $this->rcmail->get_storage();
        if (!$storage->folder_exists($folder)) {
            $storage->create_folder($folder, true);
            $storage->subscribe($folder);
        }
    }

    /**
     * Safely parse a datetime string. Returns DateTime or null on failure.
     */
    private function parse_datetime($input)
    {
        if (empty($input) || !is_string($input)) {
            return null;
        }

        // Only allow expected datetime formats (ISO 8601 / common date-time)
        // Reject strings that don't look like dates
        $cleaned = trim($input);
        if (!preg_match('/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}(:\d{2})?$/', $cleaned)) {
            return null;
        }

        try {
            $dt = new DateTime($cleaned);
            // Sanity check: reject dates too far in the future (1 year max)
            $max = new DateTime('+1 year');
            if ($dt > $max) {
                return null;
            }
            return $dt;
        } catch (Exception $e) {
            return null;
        }
    }

    /**
     * Sanitize a string for use in IMAP SEARCH commands.
     * Removes characters that could alter the IMAP search query.
     */
    private static function sanitize_imap_search($value)
    {
        // Remove CR, LF, NUL - these can break IMAP protocol
        $value = str_replace(["\r", "\n", "\0"], '', $value);
        // Escape double quotes for IMAP quoted string
        $value = str_replace('"', '\\"', $value);
        return $value;
    }

    /**
     * Validate undo_id format to prevent session key manipulation.
     */
    private function validate_undo_id($undo_id)
    {
        if (empty($undo_id) || !is_string($undo_id)) {
            return false;
        }
        // Expected format: undo_XXXXXXXX.XXXXXXXX (uniqid with more_entropy)
        return (bool) preg_match('/^undo_[a-f0-9]{13}\.[0-9]{8}$/', $undo_id);
    }

    /**
     * Clean up expired undo entries from session (older than 2 minutes).
     */
    private function cleanup_undo_session()
    {
        if (empty($_SESSION['calunaty_undo'])) {
            return;
        }

        $cutoff = time() - 120; // 2 minutes
        foreach ($_SESSION['calunaty_undo'] as $id => $entry) {
            if (isset($entry['time']) && $entry['time'] < $cutoff) {
                unset($_SESSION['calunaty_undo'][$id]);
            }
        }
    }

    // =========================================================================
    // SNOOZE
    // =========================================================================

    /**
     * Inject snooze dropdown menu HTML into the page.
     */
    public function render_snooze_menu($args)
    {
        if ($args['template'] === 'mail' || $args['template'] === 'message') {
            $html = '<div id="calunaty-snooze-menu" class="popupmenu" style="display:none;">
                <ul class="menu listing">
                    <li><a href="#" class="calunaty-snooze-option" data-snooze="tomorrow">'
                        . rcube::Q($this->gettext('snooze_tomorrow')) . '</a></li>
                    <li><a href="#" class="calunaty-snooze-option" data-snooze="next_week">'
                        . rcube::Q($this->gettext('snooze_next_week')) . '</a></li>
                    <li class="separator_below"></li>
                    <li><a href="#" class="calunaty-snooze-option" data-snooze="custom">'
                        . rcube::Q($this->gettext('snooze_pick_date')) . '</a></li>
                </ul>
                <div id="calunaty-snooze-custom" style="display:none;padding:8px;">
                    <label>' . rcube::Q($this->gettext('snooze_date_label')) . ':</label><br>
                    <input type="datetime-local" id="calunaty-snooze-datetime" class="form-control" />
                    <div style="margin-top:8px;text-align:right;">
                        <button class="btn btn-secondary btn-sm" id="calunaty-snooze-cancel">'
                            . rcube::Q($this->gettext('snooze_cancel_btn')) . '</button>
                        <button class="btn btn-primary btn-sm" id="calunaty-snooze-confirm">'
                            . rcube::Q($this->gettext('snooze_confirm')) . '</button>
                    </div>
                </div>
            </div>';

            $args['content'] = str_replace('</body>', $html . '</body>', $args['content']);
        }

        return $args;
    }

    /**
     * Handle snooze AJAX request.
     */
    public function action_snooze()
    {
        $uid     = rcube_utils::get_input_value('_uid', rcube_utils::INPUT_POST);
        $mbox    = rcube_utils::get_input_value('_mbox', rcube_utils::INPUT_POST);
        $wake_at = rcube_utils::get_input_value('_wake_at', rcube_utils::INPUT_POST);

        if (empty($uid) || empty($wake_at)) {
            $this->rcmail->output->show_message('calunaty_plus.snooze_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Validate UID is numeric
        if (!preg_match('/^[\d,]+$/', $uid)) {
            $this->rcmail->output->show_message('calunaty_plus.snooze_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Safe datetime parsing
        $wake_time = $this->parse_datetime($wake_at);
        if (!$wake_time) {
            $this->rcmail->output->show_message('calunaty_plus.invalid_date', 'error');
            $this->rcmail->output->send();
            return;
        }

        $now = new DateTime();
        if ($wake_time <= $now) {
            $this->rcmail->output->show_message('calunaty_plus.invalid_date', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Sanitize mailbox name
        $mbox = preg_replace('/[^\w\.\-\/]/', '', $mbox ?: 'INBOX');

        $storage = $this->rcmail->get_storage();
        $user_id = $this->rcmail->user->ID;

        // Get message subject and message-id for reference
        $headers = $storage->get_message_headers($uid, $mbox);
        if (!$headers) {
            $this->rcmail->output->show_message('calunaty_plus.snooze_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        $subject    = $headers->subject ?? '';
        $message_id = $headers->messageID ?? '';

        // Insert into database (all values are parameterized)
        $db = $this->rcmail->get_dbh();
        $db->query(
            "INSERT INTO " . $db->table_name('calunaty_snoozed', true)
            . " (`user_id`, `mailbox`, `uid`, `message_id`, `subject`, `wake_at`, `created_at`, `status`)"
            . " VALUES (?, ?, ?, ?, ?, ?, NOW(), 'pending')",
            $user_id,
            $mbox,
            $uid,
            $message_id,
            $subject,
            $wake_time->format('Y-m-d H:i:s')
        );

        if ($db->is_error()) {
            $this->rcmail->output->show_message('calunaty_plus.snooze_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Move message to Adiados folder
        $snooze_folder = $this->rcmail->config->get('calunaty_snooze_folder', 'Adiados');
        $this->ensure_folder($snooze_folder);
        $storage->move_message($uid, $snooze_folder, $mbox);

        // Format date for display (already validated, safe to format)
        $display_date = $wake_time->format('d/m/Y H:i');

        $this->rcmail->output->command('plugin.calunaty_snooze_done', [
            'uid' => $uid,
            'wake_at_display' => $display_date,
        ]);
        $this->rcmail->output->send();
    }

    // =========================================================================
    // SCHEDULE SEND
    // =========================================================================

    /**
     * Inject schedule send button into compose page.
     */
    public function render_schedule_button($args)
    {
        if ($args['template'] !== 'compose') {
            return $args;
        }

        $html = '<span id="calunaty-schedule-wrapper" style="display:inline-block;position:relative;">
            <button type="button" class="btn btn-secondary calunaty-schedule-btn" id="calunaty-schedule-btn">
                <span class="inner">' . rcube::Q($this->gettext('schedule_send')) . '</span>
            </button>
            <div id="calunaty-schedule-menu" class="popupmenu" style="display:none;">
                <ul class="menu listing">
                    <li><a href="#" class="calunaty-schedule-option" data-schedule="tomorrow">'
                        . rcube::Q($this->gettext('schedule_tomorrow')) . '</a></li>
                    <li><a href="#" class="calunaty-schedule-option" data-schedule="next_week">'
                        . rcube::Q($this->gettext('schedule_next_week')) . '</a></li>
                    <li class="separator_below"></li>
                    <li><a href="#" class="calunaty-schedule-option" data-schedule="custom">'
                        . rcube::Q($this->gettext('schedule_pick_date')) . '</a></li>
                </ul>
                <div id="calunaty-schedule-custom" style="display:none;padding:8px;">
                    <label>' . rcube::Q($this->gettext('schedule_date_label')) . ':</label><br>
                    <input type="datetime-local" id="calunaty-schedule-datetime" class="form-control" />
                    <div style="margin-top:8px;text-align:right;">
                        <button type="button" class="btn btn-secondary btn-sm" id="calunaty-schedule-cancel">'
                            . rcube::Q($this->gettext('schedule_cancel_btn')) . '</button>
                        <button type="button" class="btn btn-primary btn-sm" id="calunaty-schedule-confirm">'
                            . rcube::Q($this->gettext('schedule_confirm')) . '</button>
                    </div>
                </div>
            </div>
        </span>';

        $args['content'] = str_replace('</body>', $html . '</body>', $args['content']);

        return $args;
    }

    /**
     * Handle schedule send AJAX request.
     */
    public function action_schedule()
    {
        $send_at = rcube_utils::get_input_value('_send_at', rcube_utils::INPUT_POST);
        $raw_msg = rcube_utils::get_input_value('_raw_message', rcube_utils::INPUT_POST, true);
        $sender  = rcube_utils::get_input_value('_sender', rcube_utils::INPUT_POST);
        $rcpts   = rcube_utils::get_input_value('_recipients', rcube_utils::INPUT_POST);
        $subject = rcube_utils::get_input_value('_subject', rcube_utils::INPUT_POST);

        if (empty($send_at) || empty($raw_msg)) {
            $this->rcmail->output->show_message('calunaty_plus.schedule_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Safe datetime parsing
        $send_time = $this->parse_datetime($send_at);
        if (!$send_time) {
            $this->rcmail->output->show_message('calunaty_plus.invalid_date', 'error');
            $this->rcmail->output->send();
            return;
        }

        $now = new DateTime();
        if ($send_time <= $now) {
            $this->rcmail->output->show_message('calunaty_plus.invalid_date', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Limit raw message size (10 MB max)
        if (strlen($raw_msg) > 10 * 1024 * 1024) {
            $this->rcmail->output->show_message('calunaty_plus.schedule_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        $user_id = $this->rcmail->user->ID;
        $db = $this->rcmail->get_dbh();

        $db->query(
            "INSERT INTO " . $db->table_name('calunaty_scheduled', true)
            . " (`user_id`, `send_at`, `raw_message`, `sender`, `recipients`, `subject`, `created_at`, `status`)"
            . " VALUES (?, ?, ?, ?, ?, ?, NOW(), 'pending')",
            $user_id,
            $send_time->format('Y-m-d H:i:s'),
            $raw_msg,
            $sender,
            $rcpts,
            $subject
        );

        if ($db->is_error()) {
            $this->rcmail->output->show_message('calunaty_plus.schedule_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Save the message to "Agendados" folder via IMAP so user can see it
        $schedule_folder = $this->rcmail->config->get('calunaty_schedule_folder', 'Agendados');
        $this->ensure_folder($schedule_folder);

        $storage = $this->rcmail->get_storage();

        // Add X-Calunaty-Scheduled header with send_at for visibility
        $raw_with_header = 'X-Calunaty-Scheduled: ' . $send_time->format('Y-m-d H:i:s') . "\r\n"
            . 'X-Calunaty-Status: pending' . "\r\n"
            . $raw_msg;

        $storage->save_message($schedule_folder, $raw_with_header);

        // Format date for display
        $display_date = $send_time->format('d/m/Y H:i');

        $this->rcmail->output->command('plugin.calunaty_schedule_done', [
            'send_at_display' => $display_date,
        ]);
        $this->rcmail->output->send();
    }

    // =========================================================================
    // ARCHIVE
    // =========================================================================

    /**
     * Handle archive AJAX request.
     */
    public function action_archive()
    {
        $uid  = rcube_utils::get_input_value('_uid', rcube_utils::INPUT_POST);
        $mbox = rcube_utils::get_input_value('_mbox', rcube_utils::INPUT_POST);

        if (empty($uid)) {
            $this->rcmail->output->show_message('calunaty_plus.archive_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Validate UID(s) are numeric (comma-separated)
        if (!preg_match('/^[\d,]+$/', $uid)) {
            $this->rcmail->output->show_message('calunaty_plus.archive_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Sanitize mailbox name
        $mbox = preg_replace('/[^\w\.\-\/]/', '', $mbox ?: 'INBOX');

        $archive_folder = $this->rcmail->config->get('calunaty_archive_folder', 'Arquivadas');
        $this->ensure_folder($archive_folder);

        $storage = $this->rcmail->get_storage();
        $moved = $storage->move_message($uid, $archive_folder, $mbox);

        if ($moved) {
            $this->rcmail->output->command('plugin.calunaty_archive_done', [
                'uids' => $uid,
            ]);
        } else {
            $this->rcmail->output->show_message('calunaty_plus.archive_error', 'error');
        }

        $this->rcmail->output->send();
    }

    // =========================================================================
    // UNDO SEND
    // =========================================================================

    /**
     * Hook: intercept message before send.
     * Store the raw message temporarily and delay actual sending.
     */
    public function hook_before_send($args)
    {
        if (!$this->rcmail->config->get('calunaty_enable_undo_send', true)) {
            return $args;
        }

        // Clean up expired entries before adding new one
        $this->cleanup_undo_session();

        // Enforce max undo entries to prevent session bloat
        if (!empty($_SESSION['calunaty_undo']) && count($_SESSION['calunaty_undo']) >= self::MAX_UNDO_ENTRIES) {
            // Remove oldest entry
            $oldest_key = array_key_first($_SESSION['calunaty_undo']);
            unset($_SESSION['calunaty_undo'][$oldest_key]);
        }

        // Store essential data in session - avoid storing non-serializable objects
        $undo_id = uniqid('undo_', true);

        $message = $args['message'];
        $headers = $args['headers'] ?? [];

        // Build raw message string for later sending
        $raw_body = '';
        $raw_headers = '';
        if ($message instanceof Mail_mime) {
            $raw_body = $message->get();
            $raw_headers = $message->txtHeaders($headers);
        } else {
            $raw_body = is_string($message) ? $message : '';
            $raw_headers = is_string($headers) ? $headers : '';
        }

        $_SESSION['calunaty_undo'][$undo_id] = [
            'raw_headers' => $raw_headers,
            'raw_body'    => $raw_body,
            'from'        => $args['from'],
            'mailto'      => $args['mailto'],
            'subject'     => is_array($headers) ? ($headers['Subject'] ?? '') : '',
            'time'        => time(),
        ];

        // Abort the send
        $args['abort'] = true;

        // Tell JS to show the undo bar
        $this->rcmail->output->command('plugin.calunaty_undo_show', [
            'undo_id' => $undo_id,
        ]);

        return $args;
    }

    /**
     * Confirm send after undo timer expired.
     */
    public function action_undo_confirm()
    {
        $undo_id = rcube_utils::get_input_value('_undo_id', rcube_utils::INPUT_POST);

        if (!$this->validate_undo_id($undo_id) || empty($_SESSION['calunaty_undo'][$undo_id])) {
            $this->rcmail->output->send();
            return;
        }

        $data = $_SESSION['calunaty_undo'][$undo_id];
        unset($_SESSION['calunaty_undo'][$undo_id]);

        // Check if entry hasn't expired (max 2 minutes grace period)
        if ((time() - $data['time']) > 120) {
            $this->rcmail->output->show_message('calunaty_plus.send_error', 'error');
            $this->rcmail->output->send();
            return;
        }

        // Actually send the message via SMTP using stored raw data
        $smtp = $this->rcmail->get_smtp();
        $sent = $smtp->send_mail($data['from'], $data['mailto'], $data['raw_headers'], $data['raw_body']);

        if ($sent) {
            // Save to Sent folder
            $sent_folder = $this->rcmail->config->get('sent_mbox', 'Sent');
            $storage = $this->rcmail->get_storage();
            if ($storage->folder_exists($sent_folder)) {
                $full_message = $data['raw_headers'] . "\r\n" . $data['raw_body'];
                $storage->save_message($sent_folder, $full_message);
            }

            $this->rcmail->output->show_message('calunaty_plus.message_sent_confirm', 'confirmation');
        } else {
            $this->rcmail->output->show_message('calunaty_plus.send_error', 'error');
        }

        $this->rcmail->output->send();
    }

    /**
     * Cancel send (undo).
     */
    public function action_undo_cancel()
    {
        $undo_id = rcube_utils::get_input_value('_undo_id', rcube_utils::INPUT_POST);

        $compose_data = [];
        if ($this->validate_undo_id($undo_id) && !empty($_SESSION['calunaty_undo'][$undo_id])) {
            $data = $_SESSION['calunaty_undo'][$undo_id];
            $compose_data = [
                'to'      => is_array($data['mailto']) ? implode(', ', $data['mailto']) : $data['mailto'],
                'subject' => $data['subject'] ?? '',
            ];
            unset($_SESSION['calunaty_undo'][$undo_id]);
        }

        $this->rcmail->output->command('plugin.calunaty_undo_cancelled', $compose_data);
        $this->rcmail->output->send();
    }

    // =========================================================================
    // CRON: Process snoozed messages and scheduled sends
    // =========================================================================

    /**
     * CLI entry point for cron processing.
     * Call via: php /var/www/html/roundcube/plugins/calunaty_plus/calunaty_cron.php
     *
     * IMPORTANT: For IMAP operations (snooze restore, move to Sent),
     * you must configure calunaty_imap_admin_user and calunaty_imap_admin_password
     * in config.inc.php. This uses Dovecot master user authentication.
     * Without it, only SMTP sending works; IMAP folder operations are skipped.
     */
    public static function cron_process()
    {
        $rcmail = rcmail::get_instance();
        $db = $rcmail->get_dbh();
        $now = date('Y-m-d H:i:s');

        // --- Process snoozed messages ---
        $result = $db->query(
            "SELECT s.*, u.username FROM " . $db->table_name('calunaty_snoozed', true) . " s"
            . " JOIN " . $db->table_name('users', true) . " u ON u.user_id = s.user_id"
            . " WHERE s.`status` = 'pending' AND s.`wake_at` <= ?",
            $now
        );

        while ($row = $db->fetch_assoc($result)) {
            $snooze_folder = $rcmail->config->get('calunaty_snooze_folder', 'Adiados');

            $storage = self::cron_get_user_storage($rcmail, $row['username']);
            if (!$storage) {
                error_log("calunaty_plus: Cannot connect IMAP for user {$row['username']} (snooze id={$row['id']}). Configure calunaty_imap_admin_user/password.");
                continue;
            }

            $moved = false;

            // Search for the message in the snooze folder by Message-ID
            if (!empty($row['message_id'])) {
                $storage->set_folder($snooze_folder);
                $safe_msgid = self::sanitize_imap_search($row['message_id']);
                $found = $storage->search_once($snooze_folder, 'HEADER Message-ID "' . $safe_msgid . '"');

                if ($found && $found->count() > 0) {
                    $uids = $found->get();
                    $uid = $uids[0];
                    $target = $row['mailbox'] ?: 'INBOX';
                    $moved = $storage->move_message($uid, $target, $snooze_folder);

                    if ($moved) {
                        $storage->set_flag($uid, 'FLAGGED', $target);
                    }
                }
            }

            // Mark as restored only if actually moved (or if message_id is empty)
            $new_status = ($moved || empty($row['message_id'])) ? 'restored' : 'pending';
            if ($new_status === 'restored') {
                $db->query(
                    "UPDATE " . $db->table_name('calunaty_snoozed', true)
                    . " SET `status` = 'restored' WHERE `id` = ?",
                    $row['id']
                );
            }

            $storage->close();
        }

        // --- Process scheduled messages ---
        $result = $db->query(
            "SELECT s.*, u.username FROM " . $db->table_name('calunaty_scheduled', true) . " s"
            . " JOIN " . $db->table_name('users', true) . " u ON u.user_id = s.user_id"
            . " WHERE s.`status` = 'pending' AND s.`send_at` <= ?",
            $now
        );

        $schedule_folder = $rcmail->config->get('calunaty_schedule_folder', 'Agendados');
        $sent_folder = $rcmail->config->get('sent_mbox', 'Sent');

        while ($row = $db->fetch_assoc($result)) {
            $recipients = array_map('trim', explode(',', $row['recipients']));
            $recipients = array_filter($recipients, function($r) { return !empty($r); });

            if (empty($recipients)) {
                $db->query(
                    "UPDATE " . $db->table_name('calunaty_scheduled', true)
                    . " SET `status` = 'failed', `error_msg` = 'No valid recipients' WHERE `id` = ?",
                    $row['id']
                );
                continue;
            }

            // Send via SMTP
            $smtp = $rcmail->get_smtp();
            $sent = $smtp->send_mail($row['sender'], $recipients, '', $row['raw_message']);

            $new_status = $sent ? 'sent' : 'failed';
            $error = $sent ? null : $smtp->get_error();

            $db->query(
                "UPDATE " . $db->table_name('calunaty_scheduled', true)
                . " SET `status` = ?, `error_msg` = ? WHERE `id` = ?",
                $new_status,
                $error ? implode('; ', (array) $error) : null,
                $row['id']
            );

            // IMAP operations: remove from Agendados, save to Sent
            if ($sent) {
                $storage = self::cron_get_user_storage($rcmail, $row['username']);
                if (!$storage) {
                    error_log("calunaty_plus: Cannot connect IMAP for user {$row['username']} (schedule id={$row['id']}). Sent via SMTP but cannot update IMAP folders.");
                    continue;
                }

                // Remove from Agendados folder
                if ($storage->folder_exists($schedule_folder)) {
                    $storage->set_folder($schedule_folder);
                    $safe_date = self::sanitize_imap_search($row['send_at']);
                    $found = $storage->search_once(
                        $schedule_folder,
                        'HEADER X-Calunaty-Scheduled "' . $safe_date . '"'
                    );
                    if ($found && $found->count() > 0) {
                        $uids = $found->get();
                        $storage->delete_message($uids[0], $schedule_folder);
                    }
                }

                // Save to Sent folder
                if ($storage->folder_exists($sent_folder)) {
                    $clean_msg = preg_replace('/^X-Calunaty-[^\r\n]+\r?\n/mi', '', $row['raw_message']);
                    $storage->save_message($sent_folder, $clean_msg);
                }

                $storage->close();
            }
        }
    }

    /**
     * Connect to a user's IMAP account from CLI context.
     * Uses Dovecot master user authentication if configured.
     *
     * @param rcmail $rcmail
     * @param string $username The user's login username
     * @return rcube_imap|null Connected storage or null on failure
     */
    private static function cron_get_user_storage($rcmail, $username)
    {
        $admin_user = $rcmail->config->get('calunaty_imap_admin_user', '');
        $admin_pass = $rcmail->config->get('calunaty_imap_admin_password', '');

        if (empty($admin_user) || empty($admin_pass)) {
            return null;
        }

        $imap_host = $rcmail->config->get('default_host', 'localhost');
        $imap_port = $rcmail->config->get('default_port', 143);
        $imap_ssl  = null;

        // Handle host array (pick first)
        if (is_array($imap_host)) {
            $imap_host = array_key_first($imap_host)
                ?: reset($imap_host);
        }

        // Parse ssl:// or tls:// prefix
        if (preg_match('#^(ssl|tls|imaps)://#i', $imap_host, $m)) {
            $imap_ssl = strtolower($m[1]) === 'imaps' ? 'ssl' : strtolower($m[1]);
            $imap_host = preg_replace('#^(ssl|tls|imaps)://#i', '', $imap_host);
            if ($imap_ssl === 'ssl' && $imap_port === 143) {
                $imap_port = 993;
            }
        }

        // Dovecot master user auth: login as "user*masteruser" with master password
        $auth_user = $username . '*' . $admin_user;

        $storage = new rcube_imap();
        $connected = $storage->connect($imap_host, $auth_user, $admin_pass, $imap_port, $imap_ssl);

        if (!$connected) {
            error_log("calunaty_plus: IMAP connection failed for user=$username host=$imap_host:$imap_port");
            return null;
        }

        return $storage;
    }
}
