<?php
require_once __DIR__ . '/security.php';
require_post(); destroy_session(); respond(['status'=>'success']);
