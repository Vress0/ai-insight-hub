// Record the same time-based drawing used in the preview. Optional narration
// goes directly from decoded audio to the recorder, never through a microphone.
(() => {
  'use strict';
  const fps = 30;
  const formats = [
    'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4',
    'video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'
  ];
  const voicedFormats = [
    'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4',
    'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'
  ];
  const lead = .2, tail = .45;
  const voiceError = '旁白不完整或音訊已中斷，請保持分頁在前景並重新生成。';
  const unavailable = '此瀏覽器不支援影片匯出，請改用新版 Safari 或 Chrome。';
  const background = '分頁切到背景，影片匯出已中止。請重新匯出，並保持此分頁在前景。';
  const failed = '影片編碼失敗，請關閉其他佔用資源的分頁後重試，或改用其他瀏覽器。';
  const cancelled = () => new DOMException('已取消影片匯出。', 'AbortError');

  function candidates(voiced = false) {
    if (typeof MediaRecorder !== 'function' || typeof HTMLCanvasElement === 'undefined' ||
        typeof HTMLCanvasElement.prototype.captureStream !== 'function') return [];
    const list = voiced ? voicedFormats : formats;
    if (typeof MediaRecorder.isTypeSupported !== 'function') return list;
    return list.filter(type => {
      try { return MediaRecorder.isTypeSupported(type) } catch { return false }
    });
  }

  function withAudio(story, clips) {
    const scenes = globalThis.InsightVideoRender.timeline(story);
    if (!Array.isArray(clips) || clips.length !== scenes.length) throw new Error(voiceError);
    const sceneSeconds = scenes.map(({start, end}, i) => {
      const duration = clips[i]?.duration;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error(voiceError);
      return Math.max(end - start, Math.ceil((lead + duration + tail) * fps) / fps);
    });
    return {...story, narrated:true, sceneSeconds};
  }

  function audible(clip) {
    for (let ch = 0; ch < clip.numberOfChannels; ch++) {
      const samples = clip.getChannelData(ch);
      if (samples.some(n => Math.abs(n) > .0001)) return true;
    }
    return false;
  }

  function record(render, story, seconds, types, signal, onProgress, audio) {
    return new Promise((resolve, reject) => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1280;
      let ctx, stream, track, recorder, animation, timeout, watchdog;
      let settled = false, stopping = false, start, lastFrame = -1;
      const chunks = [], sources = [];
      const context = audio?.context;
      let destination, voiceTrack;

      function finish(error, blob) {
        if (settled) return;
        settled = true;
        cancelAnimationFrame(animation);
        clearTimeout(timeout);
        clearTimeout(watchdog);
        signal?.removeEventListener('abort', abort);
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pagehide', leave);
        if (track) track.onended = null;
        if (voiceTrack) voiceTrack.onended = null;
        if (voiceTrack) context.removeEventListener('statechange', checkAudio);
        if (recorder) {
          recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
          if (recorder.state !== 'inactive') {
            try { recorder.stop() } catch { /* The track may have ended first. */ }
          }
        }
        for (const source of sources) {
          try { source.stop() } catch { /* Scheduling may have failed. */ }
          source.disconnect();
        }
        destination?.disconnect();
        const tracks = new Set([...(stream?.getTracks() || []), ...(destination?.stream.getTracks() || [])]);
        for (const t of tracks) t.stop();
        canvas.width = canvas.height = 0;
        chunks.length = 0;
        if (error) reject(error);
        else resolve(blob);
      }
      const abort = () => finish(cancelled());
      const leave = () => finish(new Error(background));
      const visibility = () => { if (document.hidden) leave() };
      const fail = () => finish(new Error(failed));
      const voiceFailed = () => finish(new Error(voiceError));
      function checkAudio() {
        if (context.state !== 'running' || voiceTrack.readyState === 'ended') voiceFailed();
      }

      function draw(t) {
        render.draw(ctx, story, t);
        // Some WebKit versions capture automatically but lack requestFrame.
        if (t === 0 || t === seconds) {
          try { track?.requestFrame?.() } catch { /* Timed capture remains active. */ }
        }
      }
      function tick(now) {
        if (settled) return;
        if (document.hidden) return leave();
        try {
          // Keep the first frame until the first paint. Use elapsed time rather
          // than counting callbacks, so slower devices skip frames, not scenes.
          start ??= now;
          // Narrated scenes follow the audio clock, including on slow phones.
          const elapsed = audio ? context.currentTime - start : (now - start) / 1000;
          const frame = Math.floor(elapsed * fps);
          if (lastFrame >= 0 && elapsed >= seconds - 1 / fps) {
            draw(seconds);
            // Allow the final paint to reach the encoder before requesting stop.
            timeout = setTimeout(() => {
              if (settled) return;
              if (document.hidden) return leave();
              stopping = true;
              try { recorder.stop() } catch { fail(); return }
              timeout = setTimeout(fail, 10000);
            }, Math.ceil(1000 / fps));
            return;
          }
          if (frame !== lastFrame) {
            draw(elapsed);
            lastFrame = frame;
            if (frame > 0) onProgress?.(elapsed / seconds);
          }
          if (!settled) animation = requestAnimationFrame(tick);
        } catch { finish(new Error('無法繪製影片畫面，請重新開啟文章後再試。')) }
      }

      signal?.addEventListener('abort', abort, {once:true});
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', leave);
      try {
        ctx = canvas.getContext('2d', {alpha:false});
        draw(0);
        stream = canvas.captureStream(fps);
        track = stream.getVideoTracks()[0];
        if (!track) return fail();
        track.onended = fail;
        if (audio) {
          if (context?.state !== 'running') return voiceFailed();
          destination = context.createMediaStreamDestination();
          voiceTrack = destination.stream.getAudioTracks()[0];
          if (!voiceTrack || voiceTrack.readyState === 'ended') return voiceFailed();
          voiceTrack.onended = voiceFailed;
          context.addEventListener('statechange', checkAudio);
          stream.addTrack(voiceTrack);
          for (const clip of audio.clips) {
            const source = context.createBufferSource();
            sources.push(source);
            source.buffer = clip;
            source.connect(destination);
          }
        }
        // A positive isTypeSupported() result does not guarantee the hardware
        // encoder can be allocated. Try another format if start() throws.
        for (const mimeType of types) {
          try {
            recorder = new MediaRecorder(stream, {mimeType, videoBitsPerSecond:seconds > 100 ? 1500000 : 4500000,
              ...(audio ? {audioBitsPerSecond:128000} : {})});
            recorder.onerror = () => {
              // Chrome can report an unavailable AVC encoder asynchronously.
              // Retry with WebM only before the first scene gets underway.
              if (mimeType.startsWith('video/mp4') && lastFrame <= 0 && !stopping) {
                const error = new Error(failed);
                error.retryWebM = true;
                finish(error);
              } else fail();
            };
            recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data) };
            recorder.onstop = () => {
              if (!stopping || !chunks.length) return fail();
              const type = (chunks[0].type || recorder.mimeType || mimeType).split(';')[0];
              try { finish(null, new Blob(chunks, {type})) } catch { fail() }
            };
            // A single final chunk also avoids fragmented, individually
            // unplayable MP4 segments in Safari.
            recorder.start();
            break;
          } catch {
            if (recorder) recorder.ondataavailable = recorder.onerror = recorder.onstop = null;
            recorder = null;
          }
        }
        if (!recorder) return fail();
        if (audio) {
          start = context.currentTime;
          let next = start + lead;
          sources.forEach((source,i) => {
            source.start(next);
            next += story.sceneSeconds[i];
          });
          // Keep the audio clock active through pauses and the final frame.
          // WebKit otherwise stops muxing audio when the last source ends and
          // can encode the final video frame with a wrapped duration.
          const bed = context.createBufferSource();
          sources.push(bed);
          bed.buffer = context.createBuffer(1, 128, context.sampleRate);
          bed.loop = true;
          bed.connect(destination);
          bed.start();
        }
        watchdog = setTimeout(() => finish(new Error('影片匯出逾時，請保持畫面開啟後重試。')), seconds * 1000 + 15000);
        onProgress?.(0);
        if (!settled) animation = requestAnimationFrame(tick);
      } catch { fail() }
    });
  }

  async function create(story, {signal, onProgress, audio} = {}) {
    if (signal?.aborted) throw cancelled();
    const types = candidates(!!audio);
    if (!types.length) throw new Error(unavailable);
    if (document.hidden) throw new Error(background);
    const render = globalThis.InsightVideoRender;
    if (audio) {
      story = withAudio(story, audio.clips);
      if (!audio.clips.every(audible)) throw new Error(voiceError);
    }
    let seconds;
    try { seconds = render?.duration(story) } catch { /* Invalid input. */ }
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > (audio ? 480 : 360))
      throw new Error('影片長度超出可匯出範圍，請重新開啟文章後再試。');
    let blob;
    try {
      blob = await record(render, story, seconds, types, signal, onProgress, audio);
    } catch (error) {
      const webm = types.filter(type => type.startsWith('video/webm'));
      if (!error.retryWebM || !webm.length) throw error;
      if (signal?.aborted) throw cancelled();
      if (document.hidden) throw new Error(background);
      blob = await record(render, story, seconds, webm, signal, onProgress, audio);
    }
    onProgress?.(1);
    return blob;
  }

  globalThis.InsightVideoExport = {supported: (voiced = false) => candidates(voiced).length > 0, create, withAudio};
})();
