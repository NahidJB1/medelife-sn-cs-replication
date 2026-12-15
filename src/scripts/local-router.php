<?php
// PHP development server only. Mirrors Apache's private-file routing.
if (PHP_SAPI!=='cli-server') { http_response_code(404); exit; }
$path=rawurldecode(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH));
if (preg_match('~^/api/(?:security|db_connect|crypto|uploads|community_domain|angel_guard|family_guard|pharmacy_guard)\.php$~i',$path)) { http_response_code(404); exit; }
if (str_contains($path,'..') || str_contains($path,'\\') || preg_match('~(?:^|/)\.|^/(?:scripts|tests|docs|migrations|node_modules|test-results|playwright-report)(?:/|$)|\.(?:sql|log|bak|zip|md|jsonl|ini|env|txt|cjs|ps1|sh|lock|yml|yaml)$~i',$path) || in_array(strtolower($path),['/package.json','/package-lock.json','/composer.json','/composer.lock','/cookies.txt','/playwright.config.cjs','/show_db.php','/license'],true)) { http_response_code(403); exit; }
header('X-Content-Type-Options: nosniff'); header('Referrer-Policy: same-origin'); header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: blob: https://ui-avatars.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
if (str_starts_with($path,'/uploads/')) { $_GET['path']=ltrim($path,'/'); require __DIR__.'/../api/file.php'; return true; }
$root=realpath(__DIR__.'/..');
if ($path==='/') $path='/index.html';
$file=$root.$path;
if (!is_file($file) && is_file($file.'.html')) $file.='.html';
if (!is_file($file)) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    readfile($root.'/404.html');
    return true;
}
if (pathinfo($file,PATHINFO_EXTENSION)==='php') { chdir(dirname($file)); require $file; return true; }
$types=['html'=>'text/html; charset=utf-8','css'=>'text/css; charset=utf-8','js'=>'application/javascript; charset=utf-8','svg'=>'image/svg+xml','json'=>'application/json'];
$ext=pathinfo($file,PATHINFO_EXTENSION);
if (!isset($types[$ext])) {
    http_response_code(404);
    header('Content-Type: text/html; charset=utf-8');
    readfile($root.'/404.html');
    return true;
}
header('Content-Type: '.$types[$ext]); readfile($file); return true;
