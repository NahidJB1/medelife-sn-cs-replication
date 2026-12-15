<?php
require_once __DIR__.'/crypto.php';
function validate_upload(array $file, bool $document=false): string {
    if (($file['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name']??'') || ($file['size']??0)>8*1024*1024) fail(422,'Choose a file smaller than 8 MB.');
    $map=['image/jpeg'=>'jpg','image/png'=>'png','image/webp'=>'webp'];
    if ($document) $map['application/pdf']='pdf';
    $mime=(new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    if (!isset($map[$mime])) fail(422,'Use a JPG, PNG, WebP'.($document?' or PDF':'').' file.');
    if (str_starts_with($mime,'image/')) {
        $size=getimagesize($file['tmp_name']);
        if (!$size || $size[0]*$size[1]>25000000) fail(422,'Image dimensions are too large.');
    }
    return $map[$mime];
}
function private_storage(): string {
    $dir=env_value('MEDELIFE_PRIVATE_DIR');
    if (!$dir) throw new RuntimeException('Private storage must be configured outside the web root');
    if (!is_dir($dir) && !mkdir($dir,0700,true)) throw new RuntimeException('Cannot create private storage');
    $resolved=realpath($dir); $root=realpath(__DIR__.'/..');
    $normalized=strtolower(str_replace('\\','/',$resolved)); $web=strtolower(str_replace('\\','/',$root));
    if ($normalized===$web || str_starts_with($normalized,$web.'/')) throw new RuntimeException('Private storage must be outside the web root');
    return $resolved;
}
function uploads_storage(): string {
    $configured = trim((string)env_value('MEDELIFE_UPLOADS_DIR', ''));
    if ($configured === '') {
        $fallback = __DIR__ . '/../uploads';
        if (!is_dir($fallback) && !mkdir($fallback, 0750, true)) throw new RuntimeException('Cannot create uploads storage');
        $resolved = realpath($fallback);
        if (!$resolved) throw new RuntimeException('Cannot resolve uploads storage');
        return $resolved;
    }
    if (!is_dir($configured) && !mkdir($configured, 0750, true)) throw new RuntimeException('Cannot create uploads storage');
    $resolved = realpath($configured); $root = realpath(__DIR__ . '/..');
    if (!$resolved || !$root) throw new RuntimeException('Invalid uploads storage path');
    $normalized = strtolower(str_replace('\\', '/', $resolved)); $web = strtolower(str_replace('\\', '/', $root));
    if ($normalized === $web || str_starts_with($normalized, $web . '/')) {
        throw new RuntimeException('Uploads storage must be outside the web root when configured');
    }
    return $resolved;
}
function upload_subpath(string $relative): ?string {
    if (!preg_match('~^uploads/((?:community/|avatars/|covers/|verifications/)?[a-zA-Z0-9_.-]+)$~', $relative, $m)) return null;
    if (str_contains($relative, '..')) return null;
    return $m[1];
}
function upload_target_path(string $relative): string {
    $sub = upload_subpath($relative);
    if ($sub === null) throw new RuntimeException('Invalid upload path');
    $target = uploads_storage() . '/' . $sub;
    if (!is_dir(dirname($target)) && !mkdir(dirname($target), 0750, true)) throw new RuntimeException('Cannot create upload directory');
    return $target;
}
function find_upload_file(string $relative): ?string {
    $sub = upload_subpath($relative);
    if ($sub === null) return null;
    $bases = [uploads_storage(), realpath(__DIR__ . '/../uploads')];
    foreach ($bases as $base) {
        if (!$base) continue;
        $file = realpath($base . '/' . $sub);
        if ($file && str_starts_with(strtolower($file), strtolower($base . DIRECTORY_SEPARATOR)) && is_file($file)) {
            return $file;
        }
    }
    return null;
}
function save_upload(array $file, string $kind, string $ownerUid = '', string $reportType = '', string $privacyLevel = 'all', string $uploadedBy = '', ?int $rowVersion = null): string {
    $isPublicImage = in_array($kind, ['community', 'avatars', 'covers'], true);
    $ext=validate_upload($file, !$isPublicImage);
    $name=bin2hex(random_bytes(20)).'.'.$ext;
    if ($isPublicImage) {
        $relative='uploads/'.$kind.'/'.$name; $target=upload_target_path($relative);
        // Re-encode public images to strip executable trailers and EXIF location metadata.
        $image=imagecreatefromstring(file_get_contents($file['tmp_name']));
        if (!$image) fail(422,'The image could not be decoded.');
        $saved=match($ext){'jpg'=>imagejpeg($image,$target,88),'png'=>imagepng($image,$target,6),'webp'=>imagewebp($image,$target,88)};
        imagedestroy($image);
        if (!$saved) throw new RuntimeException('Upload failed');
        return $relative;
    }
    $relative='private/'.$name.'.enc';
    $scope = ($kind === 'reports') ? 'reports' : 'verification';
    $effectiveVer = ($kind === 'reports') ? ($rowVersion ?? 1) : null;
    $context = ($ownerUid !== '') ? phi_file_context($scope, $ownerUid, $relative, $reportType, $privacyLevel, $uploadedBy, '', $effectiveVer) : '';
    $encrypted=encrypt_phi_bytes((string)file_get_contents($file['tmp_name']), $context);
    if (file_put_contents(private_storage().'/'.$name.'.enc',$encrypted,LOCK_EX)===false) throw new RuntimeException('Upload failed');
    return $relative;
}
function upload_images(?array $files, int $max = 4): array {
    if (!$files || empty($files['name'][0])) return [];
    if (!is_array($files['name']) || count($files['name'])>$max) fail(422,"Add up to {$max} images.");
    $normalized=[];
    foreach ($files['name'] as $i=>$name) {
        $file=[]; foreach (['name','tmp_name','error','size'] as $key) $file[$key]=$files[$key][$i]??null;
        validate_upload($file); $normalized[]=$file;
    }
    return array_map(fn($f)=>save_upload($f,'community'),$normalized);
}
function delete_stored_file(?string $path): void {
    if (!$path) return;
    $path = preg_replace('~^\.\./~', '', trim($path));
    if (str_starts_with($path, 'private/') && preg_match('~^private/[a-f0-9]+\.(?:pdf|jpg|png|webp)\.enc$~', $path)) {
        $file = private_storage() . '/' . basename($path);
        if (is_file($file)) @unlink($file);
        return;
    }
    $sub = upload_subpath($path);
    if ($sub !== null) {
        $bases = [uploads_storage()];
        if (!str_starts_with(basename($sub), 'seed_')) {
            $bases[] = realpath(__DIR__ . '/../uploads');
        }
        foreach ($bases as $base) {
            if (!$base) continue;
            $file = realpath($base . '/' . $sub);
            if ($file && str_starts_with(strtolower($file), strtolower($base . DIRECTORY_SEPARATOR)) && is_file($file)) {
                @unlink($file);
            }
        }
    }
}
