<?php
if (PHP_SAPI!=='cli-server') { http_response_code(404); exit; }
require __DIR__.'/environment.php';
require __DIR__.'/../scripts/local-router.php';
