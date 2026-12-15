<?php
require_once __DIR__ . '/security.php';
respond(['csrf_token' => $_SESSION['csrf_token']]);
