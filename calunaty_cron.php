#!/usr/bin/env php
<?php

/**
 * Calunaty Plus - Cron script
 *
 * Process snoozed emails and scheduled sends.
 *
 * Usage: Add to crontab:
 *   * * * * * php /var/www/html/roundcube/plugins/calunaty_plus/calunaty_cron.php
 */

// Block web access - this script must only run via CLI
if (php_sapi_name() !== 'cli') {
    http_response_code(403);
    exit('Access denied.');
}

define('INSTALL_PATH', realpath(__DIR__ . '/../../') . '/');

require_once INSTALL_PATH . 'program/include/clisetup.php';

// Initialize Roundcube
$rcmail = rcmail::get_instance(0, 'cli');

// Load plugin config
$rcmail->config->load_from_file(INSTALL_PATH . 'plugins/calunaty_plus/config.inc.php');

// Load plugin and run cron
require_once __DIR__ . '/calunaty_plus.php';
calunaty_plus::cron_process();

echo "[" . date('Y-m-d H:i:s') . "] Calunaty Plus cron completed.\n";
