<?php
// Only used by the disposable local test runner, never by application entry points.
if (!in_array(PHP_SAPI,['cli','cli-server'],true)) { http_response_code(404); exit; }
putenv('MEDELIFE_DB_HOST=127.0.0.1'); putenv('MEDELIFE_DB_PORT=3306');
putenv('MEDELIFE_DB_NAME=medelife_test'); putenv('MEDELIFE_DB_USER=root'); putenv('MEDELIFE_DB_PASSWORD=');
putenv('MEDELIFE_HTTPS=0');
putenv('MEDELIFE_PRIVATE_DIR='.sys_get_temp_dir().'/medelife-test-tools/private');
putenv('MEDELIFE_AES_KEY='.base64_encode(str_repeat('t',32)));
