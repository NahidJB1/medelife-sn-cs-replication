(function () {
    'use strict';

    function makeEl(tag, attrs, ...children) {
        const node = document.createElement(tag);
        if (attrs) {
            Object.entries(attrs).forEach(([k, v]) => {
                if (v === null || v === undefined || v === false) return;
                if (k === 'class') node.className = String(v);
                else if (k === 'text') node.textContent = String(v);
                else if (k.startsWith('on') && typeof v === 'function') {
                    node.addEventListener(k.slice(2).toLowerCase(), v);
                } else {
                    node.setAttribute(k, v === true ? '' : String(v));
                }
            });
        }
        children.forEach((child) => {
            if (child === null || child === undefined || child === false) return;
            node.append(typeof child === 'string' ? document.createTextNode(child) : child);
        });
        return node;
    }

    function iconSvg(kind) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '18');
        svg.setAttribute('height', '18');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');

        const addPath = (d) => {
            const p = document.createElementNS(ns, 'path');
            p.setAttribute('d', d);
            svg.appendChild(p);
        };
        const addCircle = (cx, cy, r) => {
            const c = document.createElementNS(ns, 'circle');
            c.setAttribute('cx', String(cx));
            c.setAttribute('cy', String(cy));
            c.setAttribute('r', String(r));
            svg.appendChild(c);
        };

        if (kind === 'upload') {
            addPath('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4');
            addPath('M17 8l-5-5-5 5');
            addPath('M12 3v12');
        } else if (kind === 'camera') {
            addPath('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z');
            addCircle(12, 13, 4);
        } else if (kind === 'health') {
            addCircle(12, 8, 4);
            addPath('M4 20c1.8-3.8 5-5.5 8-5.5s6.2 1.7 8 5.5');
        } else if (kind === 'rotate') {
            addPath('M21 12a9 9 0 1 1-2.64-6.36');
            addPath('M21 3v6h-6');
        } else if (kind === 'close') {
            addPath('M18 6L6 18');
            addPath('M6 6l12 12');
        } else if (kind === 'reset') {
            addPath('M3 12a9 9 0 1 0 3-6.7L3 8');
            addPath('M3 3v5h5');
        }
        return svg;
    }

    const DEFAULT_CROP = {
        shape: 'circle',
        stageW: 280,
        stageH: 280,
        cropW: 244,
        cropH: 244,
        outW: 512,
        outH: 512,
        hint: 'Drag the photo to position it inside the circle.',
    };

    function resolveCropConfig(crop) {
        return { ...DEFAULT_CROP, ...(crop || {}) };
    }

    function openCropperModal(initialFile, opts = {}) {
        const pickerOpts = {
            title: opts.title || 'Update profile picture',
            cropTitle: opts.cropTitle || '',
            crop: resolveCropConfig(opts.crop),
            allowHealthPhoto: Boolean(opts.allowHealthPhoto),
            healthPhotoUrl: opts.healthPhotoUrl || '',
            onUploadBlob: opts.onUploadBlob || opts.onSaveBlob,
            onUseHealthPhoto: opts.onUseHealthPhoto,
            onCancel: opts.onCancel,
        };
        return mountPhotoModal({ ...pickerOpts, initialFile });
    }

    function openPhotoPicker(opts = {}) {
        return mountPhotoModal({
            title: opts.title || 'Update profile picture',
            cropTitle: opts.cropTitle || '',
            crop: resolveCropConfig(opts.crop),
            presets: Array.isArray(opts.presets) ? opts.presets : null,
            selectedPresetId: opts.selectedPresetId || '',
            allowDefaultReset: Boolean(opts.allowDefaultReset),
            resetLabel: opts.resetLabel || 'Reset to default cover',
            onSelectPreset: opts.onSelectPreset,
            onResetDefault: opts.onResetDefault,
            allowHealthPhoto: Boolean(opts.allowHealthPhoto),
            healthPhotoUrl: opts.healthPhotoUrl || '',
            onUploadBlob: opts.onUploadBlob,
            onUseHealthPhoto: opts.onUseHealthPhoto,
            onCancel: opts.onCancel,
            initialFile: opts.initialFile || null,
        });
    }

    function mountPhotoModal(opts) {
        const previousFocus = document.activeElement;
        const backdrop = makeEl('div', {
            class: 'ml-photo-backdrop',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-labelledby': 'mlPhotoModalTitle',
        });
        const card = makeEl('div', { class: 'ml-photo-dialog' });
        const titleEl = makeEl('h3', { id: 'mlPhotoModalTitle', class: 'ml-photo-title', text: opts.title });
        const closeBtn = makeEl('button', {
            type: 'button',
            class: 'ml-photo-close',
            'aria-label': 'Close photo dialog',
        }, iconSvg('close'));
        const header = makeEl('div', { class: 'ml-photo-header' }, titleEl, closeBtn);
        const body = makeEl('div', { class: 'ml-photo-body' });
        const errorBox = makeEl('p', { class: 'ml-photo-error', hidden: true });
        card.append(header, errorBox, body);
        backdrop.append(card);
        const hostDialog = document.querySelector('dialog[open]');
        (hostDialog || document.body).append(backdrop);

        let activeStream = null;
        let objectUrl = null;
        let closed = false;

        function stopCamera() {
            if (activeStream) {
                activeStream.getTracks().forEach((t) => {
                    try { t.stop(); } catch (_) {}
                });
                activeStream = null;
            }
        }

        function revokeObjectUrl() {
            if (objectUrl) {
                URL.revokeObjectURL(objectUrl);
                objectUrl = null;
            }
        }

        function setError(msg) {
            if (!msg) {
                errorBox.hidden = true;
                errorBox.textContent = '';
            } else {
                errorBox.hidden = false;
                errorBox.textContent = msg;
            }
        }

        function onDialogCancel(e) {
            e.preventDefault();
            close('cancel');
        }
        if (hostDialog) {
            hostDialog.addEventListener('cancel', onDialogCancel);
        }

        function close(reason = 'cancel') {
            if (closed) return;
            closed = true;
            stopCamera();
            revokeObjectUrl();
            document.removeEventListener('keydown', onKeyDown);
            if (hostDialog) {
                hostDialog.removeEventListener('cancel', onDialogCancel);
            }
            backdrop.remove();
            if (previousFocus && typeof previousFocus.focus === 'function') {
                try { previousFocus.focus(); } catch (_) {}
            }
            if (reason === 'cancel' && typeof opts.onCancel === 'function') {
                opts.onCancel();
            }
        }

        function onKeyDown(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                close('cancel');
            }
        }
        document.addEventListener('keydown', onKeyDown);
        closeBtn.addEventListener('click', () => close('cancel'));
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close('cancel');
        });

        function showChooser() {
            stopCamera();
            setError('');
            titleEl.textContent = opts.title || 'Update profile picture';
            const uploadInput = makeEl('input', {
                type: 'file',
                class: 'ml-photo-file-input',
                accept: 'image/jpeg,image/png,image/webp,image/gif',
                'aria-label': 'Upload profile picture file',
            });
            const captureInput = makeEl('input', {
                type: 'file',
                class: 'ml-photo-capture-input',
                accept: 'image/*',
                capture: 'user',
                'aria-label': 'Take profile picture from device',
            });

            uploadInput.addEventListener('change', () => {
                const file = uploadInput.files && uploadInput.files[0];
                if (file) openCropStep(file);
            });
            captureInput.addEventListener('change', () => {
                const file = captureInput.files && captureInput.files[0];
                if (file) openCropStep(file);
            });

            const isRectCrop = opts.crop && opts.crop.shape === 'rect';
            const blocks = [];

            if (opts.presets && opts.presets.length) {
                const sectionTitle = makeEl('p', { class: 'ml-photo-section-label', text: 'System-built covers' });
                const grid = makeEl('div', { class: 'ml-photo-presets' });
                opts.presets.forEach((preset) => {
                    const isSelected = opts.selectedPresetId === preset.id;
                    const item = makeEl('button', {
                        type: 'button',
                        class: 'ml-photo-preset' + (isSelected ? ' is-selected' : ''),
                        'data-preset-id': preset.id,
                        'aria-pressed': String(isSelected),
                    },
                        makeEl('img', { src: preset.url, alt: '', class: 'ml-photo-preset-img' }),
                        makeEl('span', { class: 'ml-photo-preset-label', text: preset.label })
                    );
                    item.addEventListener('click', async () => {
                        if (typeof opts.onSelectPreset !== 'function') return;
                        setError('');
                        item.disabled = true;
                        try {
                            await opts.onSelectPreset(preset.id);
                            close('saved');
                        } catch (err) {
                            setError((err && err.message) || 'Could not update cover theme.');
                            item.disabled = false;
                        }
                    });
                    grid.append(item);
                });
                blocks.push(sectionTitle, grid);
            }

            const list = makeEl('div', { class: 'ml-photo-options' });

            const uploadBtn = makeEl('button', { type: 'button', class: 'ml-photo-option ml-photo-option-primary' },
                makeEl('span', { class: 'ml-photo-option-icon' }, iconSvg('upload')),
                makeEl('span', { class: 'ml-photo-option-copy' },
                    makeEl('strong', { text: isRectCrop ? 'Upload custom cover' : 'Upload photo' }),
                    makeEl('span', { text: isRectCrop ? 'Choose a JPG, PNG or WebP image and crop your banner.' : 'Choose a JPG, PNG or WebP image and crop before saving.' })
                )
            );
            uploadBtn.addEventListener('click', () => uploadInput.click());

            const takeBtn = makeEl('button', { type: 'button', class: 'ml-photo-option' },
                makeEl('span', { class: 'ml-photo-option-icon' }, iconSvg('camera')),
                makeEl('span', { class: 'ml-photo-option-copy' },
                    makeEl('strong', { text: 'Take photo' }),
                    makeEl('span', { text: isRectCrop ? 'Use your camera to capture a banner photo.' : 'Use your camera to snap a new profile picture.' })
                )
            );
            takeBtn.addEventListener('click', () => openCameraStep(captureInput));

            list.append(uploadBtn, takeBtn);

            if (opts.allowDefaultReset && typeof opts.onResetDefault === 'function') {
                const resetDefaultBtn = makeEl('button', { type: 'button', class: 'ml-photo-option', 'data-action': 'reset-default-cover' },
                    makeEl('span', { class: 'ml-photo-option-icon' }, iconSvg('reset')),
                    makeEl('span', { class: 'ml-photo-option-copy' },
                        makeEl('strong', { text: opts.resetLabel || 'Reset to default cover' }),
                        makeEl('span', { text: 'Switch back to the default system-built cover artwork.' })
                    )
                );
                resetDefaultBtn.addEventListener('click', async () => {
                    setError('');
                    resetDefaultBtn.disabled = true;
                    try {
                        await opts.onResetDefault();
                        close('saved');
                    } catch (err) {
                        setError((err && err.message) || 'Could not reset cover image.');
                        resetDefaultBtn.disabled = false;
                    }
                });
                list.append(resetDefaultBtn);
            }

            if (opts.allowHealthPhoto && opts.healthPhotoUrl) {
                const thumb = makeEl('img', {
                    src: opts.healthPhotoUrl,
                    alt: '',
                    class: 'ml-photo-health-thumb',
                });
                const healthBtn = makeEl('button', { type: 'button', class: 'ml-photo-option', 'data-action': 'use-health-photo' },
                    makeEl('span', { class: 'ml-photo-option-icon' }, thumb),
                    makeEl('span', { class: 'ml-photo-option-copy' },
                        makeEl('strong', { text: 'Use health profile image' }),
                        makeEl('span', { text: 'Copy your current health avatar without linking future updates.' })
                    )
                );
                healthBtn.addEventListener('click', async () => {
                    if (typeof opts.onUseHealthPhoto !== 'function') return;
                    setError('');
                    healthBtn.disabled = true;
                    try {
                        await opts.onUseHealthPhoto();
                        close('saved');
                    } catch (err) {
                        setError((err && err.message) || 'Could not copy your health profile image.');
                        healthBtn.disabled = false;
                    }
                });
                list.append(healthBtn);
            }

            const hint = makeEl('p', {
                class: 'ml-photo-hint',
                text: opts.presets
                    ? 'Pick a built-in theme above or upload and crop your own banner photo.'
                    : 'You can drag to reposition and zoom to frame your circular profile picture.',
            });

            body.replaceChildren(...blocks, list, hint, uploadInput, captureInput);
        }

        async function openCameraStep(fallbackCaptureInput) {
            setError('');
            titleEl.textContent = 'Take profile photo';

            if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
                setError('Live camera access is unavailable in this browser. Choose a photo from your device instead.');
                if (fallbackCaptureInput) fallbackCaptureInput.click();
                return;
            }

            const video = makeEl('video', { class: 'ml-photo-video', autoplay: true, playsinline: true, muted: true });
            const stage = makeEl('div', { class: 'ml-photo-camera-stage' }, video);
            const snapBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-primary', disabled: true, text: 'Capture photo' });
            const backBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', text: 'Back' });
            const deviceBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', text: 'Choose file instead' });

            backBtn.addEventListener('click', () => showChooser());
            deviceBtn.addEventListener('click', () => {
                if (fallbackCaptureInput) fallbackCaptureInput.click();
            });

            const actions = makeEl('div', { class: 'ml-photo-actions' }, backBtn, deviceBtn, snapBtn);
            body.replaceChildren(stage, actions);

            try {
                activeStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
                if (closed) {
                    stopCamera();
                    return;
                }
                video.srcObject = activeStream;
                await video.play();
                snapBtn.disabled = false;
            } catch (_) {
                stopCamera();
                setError('Camera permission was denied or no camera was found. Choose a file from your device instead.');
                return;
            }

            snapBtn.addEventListener('click', () => {
                const vw = video.videoWidth || 640;
                const vh = video.videoHeight || 640;
                const canvas = document.createElement('canvas');
                canvas.width = vw;
                canvas.height = vh;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(video, 0, 0, vw, vh);
                canvas.toBlob((blob) => {
                    if (!blob) {
                        setError('Could not capture frame from camera.');
                        return;
                    }
                    stopCamera();
                    openCropStep(blob);
                }, 'image/jpeg', 0.92);
            });
        }

        function openCropStep(fileOrBlob) {
            stopCamera();
            revokeObjectUrl();
            setError('');
            titleEl.textContent = opts.cropTitle || (opts.crop.shape === 'rect' ? 'Crop cover photo' : 'Crop profile picture');

            if (!fileOrBlob || (fileOrBlob.type && !fileOrBlob.type.startsWith('image/'))) {
                setError('Please select a valid image file (JPG, PNG, or WebP).');
                showChooser();
                return;
            }

            objectUrl = URL.createObjectURL(fileOrBlob);
            const img = new Image();
            img.onload = () => renderCropper(img);
            img.onerror = () => {
                setError('That file could not be read as an image. Please try another file.');
                showChooser();
            };
            img.src = objectUrl;
        }

        function renderCropper(img) {
            const { shape, stageW, stageH, cropW, cropH, outW, outH, hint: cropHint } = opts.crop;
            const isRect = shape === 'rect';

            const canvas = makeEl('canvas', {
                class: 'ml-cropper-canvas',
                width: String(stageW),
                height: String(stageH),
                'aria-label': isRect ? 'Drag to reposition cover photo crop' : 'Drag to reposition profile picture crop',
            });
            const overlay = makeEl('div', {
                class: 'ml-cropper-ring' + (isRect ? ' ml-cropper-ring--rect' : ''),
                'aria-hidden': 'true',
            });
            const stage = makeEl('div', {
                class: 'ml-cropper-stage' + (isRect ? ' ml-cropper-stage--cover' : ''),
            }, canvas, overlay);

            const zoomSlider = makeEl('input', {
                type: 'range',
                class: 'ml-cropper-range',
                min: '1',
                max: '3',
                step: '0.01',
                value: '1',
                'aria-label': 'Zoom photo',
            });
            const zoomOutBtn = makeEl('button', { type: 'button', class: 'ml-cropper-step', 'aria-label': 'Zoom out', text: '-' });
            const zoomInBtn = makeEl('button', { type: 'button', class: 'ml-cropper-step', 'aria-label': 'Zoom in', text: '+' });
            const rotateBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', title: 'Rotate 90 degrees' }, iconSvg('rotate'), 'Rotate');
            const resetBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', text: 'Reset' });

            const zoomRow = makeEl('div', { class: 'ml-cropper-zoom-row' },
                makeEl('span', { class: 'ml-cropper-label', text: 'Zoom' }),
                zoomOutBtn,
                zoomSlider,
                zoomInBtn
            );
            const toolsRow = makeEl('div', { class: 'ml-cropper-tools' }, rotateBtn, resetBtn);

            const chooseAnotherBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', text: 'Choose another' });
            const cancelBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-ghost', text: 'Cancel' });
            const saveBtn = makeEl('button', { type: 'button', class: 'ml-btn ml-btn-primary', text: 'Save photo' });
            const actions = makeEl('div', { class: 'ml-photo-actions' }, chooseAnotherBtn, cancelBtn, saveBtn);

            const hint = makeEl('p', { class: 'ml-photo-hint', text: cropHint || 'Drag the photo to position it inside the circle.' });
            body.replaceChildren(stage, hint, zoomRow, toolsRow, actions);

            let zoom = 1;
            let rotation = 0; // degrees (0, 90, 180, 270)
            let offsetX = 0;
            let offsetY = 0;

            function getEffectiveDims() {
                const swapped = rotation % 180 !== 0;
                return {
                    w: swapped ? img.naturalHeight : img.naturalWidth,
                    h: swapped ? img.naturalWidth : img.naturalHeight,
                };
            }

            function getBaseScale(targetW, targetH) {
                const { w, h } = getEffectiveDims();
                return Math.max(targetW / w, targetH / h);
            }

            function clampOffsets() {
                const { w, h } = getEffectiveDims();
                const scale = getBaseScale(cropW, cropH) * zoom;
                const drawnW = w * scale;
                const drawnH = h * scale;
                const maxX = Math.max(0, (drawnW - cropW) / 2);
                const maxY = Math.max(0, (drawnH - cropH) / 2);
                offsetX = Math.max(-maxX, Math.min(maxX, offsetX));
                offsetY = Math.max(-maxY, Math.min(maxY, offsetY));
            }

            function drawToCanvas(targetCanvas, targetW, targetH, targetCropW, targetCropH) {
                const ctx = targetCanvas.getContext('2d');
                ctx.clearRect(0, 0, targetW, targetH);
                ctx.fillStyle = '#0f172a';
                ctx.fillRect(0, 0, targetW, targetH);

                const ratio = targetCropW / cropW;
                const scale = getBaseScale(targetCropW, targetCropH) * zoom;
                ctx.save();
                ctx.translate(targetW / 2 + offsetX * ratio, targetH / 2 + offsetY * ratio);
                ctx.rotate((rotation * Math.PI) / 180);
                ctx.scale(scale, scale);
                ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
                ctx.restore();
            }

            function redraw() {
                clampOffsets();
                drawToCanvas(canvas, stageW, stageH, cropW, cropH);
                zoomSlider.value = zoom.toFixed(2);
            }

            let dragging = false;
            let lastX = 0;
            let lastY = 0;

            canvas.addEventListener('pointerdown', (e) => {
                dragging = true;
                lastX = e.clientX;
                lastY = e.clientY;
                if (typeof canvas.setPointerCapture === 'function') {
                    canvas.setPointerCapture(e.pointerId);
                }
            });
            canvas.addEventListener('pointermove', (e) => {
                if (!dragging) return;
                offsetX += e.clientX - lastX;
                offsetY += e.clientY - lastY;
                lastX = e.clientX;
                lastY = e.clientY;
                redraw();
            });
            const stopDrag = (e) => {
                if (!dragging) return;
                dragging = false;
                if (e && typeof canvas.releasePointerCapture === 'function') {
                    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
                }
            };
            canvas.addEventListener('pointerup', stopDrag);
            canvas.addEventListener('pointercancel', stopDrag);
            canvas.addEventListener('wheel', (e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.1 : -0.1;
                zoom = Math.max(1, Math.min(3, zoom + delta));
                redraw();
            }, { passive: false });

            zoomSlider.addEventListener('input', () => {
                zoom = Math.max(1, Math.min(3, parseFloat(zoomSlider.value) || 1));
                redraw();
            });
            zoomOutBtn.addEventListener('click', () => {
                zoom = Math.max(1, zoom - 0.15);
                redraw();
            });
            zoomInBtn.addEventListener('click', () => {
                zoom = Math.min(3, zoom + 0.15);
                redraw();
            });
            rotateBtn.addEventListener('click', () => {
                rotation = (rotation + 90) % 360;
                offsetX = 0;
                offsetY = 0;
                redraw();
            });
            resetBtn.addEventListener('click', () => {
                zoom = 1;
                rotation = 0;
                offsetX = 0;
                offsetY = 0;
                redraw();
            });
            chooseAnotherBtn.addEventListener('click', () => showChooser());
            cancelBtn.addEventListener('click', () => close('cancel'));

            saveBtn.addEventListener('click', () => {
                if (typeof opts.onUploadBlob !== 'function') {
                    close('saved');
                    return;
                }
                setError('');
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';

                const out = document.createElement('canvas');
                out.width = outW;
                out.height = outH;
                drawToCanvas(out, outW, outH, outW, outH);

                out.toBlob(async (blob) => {
                    if (!blob) {
                        setError('Could not prepare cropped image.');
                        saveBtn.disabled = false;
                        saveBtn.textContent = 'Save photo';
                        return;
                    }
                    try {
                        await opts.onUploadBlob(blob);
                        close('saved');
                    } catch (err) {
                        setError((err && err.message) || 'Could not save profile picture.');
                        saveBtn.disabled = false;
                        saveBtn.textContent = 'Save photo';
                    }
                }, 'image/jpeg', 0.92);
            });

            redraw();
        }

        if (opts.initialFile) {
            openCropStep(opts.initialFile);
        } else {
            showChooser();
        }

        return { close };
    }

    window.openPhotoPicker = openPhotoPicker;
    window.openPhotoCropper = openCropperModal;
})();
