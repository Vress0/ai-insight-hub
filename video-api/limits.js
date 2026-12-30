'use strict';

// The original public scripts use at most four points. Longer jobs must
// explicitly opt into one of the three lesson formats before any charge.
const modes = ['quick', 'principle', 'practice'];
const validMode = mode => modes.includes(mode);
const validRevision = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const maxScenes = 30;
const maxSeconds = 480; // Includes speech lead-ins and room for slower delivery.
const maxBytes = 96 * 1024 * 1024;

function checkScript(story) {
  const lesson = validMode(story?.mode);
  const line = (text, limit) => typeof text === 'string' && text.trim().length && text.length <= limit;
  return !!story && (story.mode === undefined || lesson) && !!line(story.title, 160) &&
    Array.isArray(story.points) && story.points.length > 0 &&
    story.points.length < (lesson ? maxScenes : 5) &&
    Array.from(story.points).every(point => line(point?.text, lesson ? 80 : 160));
}

module.exports = {validMode, validRevision, checkScript, maxScenes, maxSeconds, maxBytes};
