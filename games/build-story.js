// Build a Story: players take turns adding one sentence to a group story.
// Every round each player writes once, starting with a different player each round.
// The story builds up line by line on the board. After the last round the host can add one more round.
import { esc, pick } from '../js/utils.js';
import { avatarHTML, toast } from '../js/ui.js';
import { db } from '../js/database.js';
import { loadSheet } from '../js/data.js';

const MAX = 180;

// Optional: the first writer can get an idea from the "storyIdeas" sheet tab (ID, Idea, Active).
async function randomIdea() {
  try {
    const rows = (await loadSheet('storyIdeas')).rows.filter(r => r.idea);
    return rows.length ? pick(rows).idea : '';
  } catch {
    return '';
  }
}
let timers = [];
const clearTimers = () => { timers.forEach(stop => stop()); timers = []; };

const storyOf = d => {
  const s = d?.story;
  if (!s) return [];
  const arr = Array.isArray(s) ? s : Object.keys(s).sort((a, b) => a - b).map(k => s[k]);
  return arr.filter(Boolean);
};

function boardHTML(ctx, lines, writer) {
  let lastRound = null;
  const items = lines.map((l, i) => {
    const sep = l.r !== lastRound ? `<li class="story-sep">Round ${Number(l.r) || 1}</li>` : '';
    lastRound = l.r;
    if (l.skip) return `${sep}<li class="story-line skip">${avatarHTML(ctx.player(l.by), 'sm')}<span>${esc(ctx.name(l.by))} passed</span></li>`;
    return `${sep}<li class="story-line ${i === lines.length - 1 ? 'new' : ''}">${avatarHTML(ctx.player(l.by), 'sm')}<p>${esc(l.t)}</p></li>`;
  }).join('');
  const typing = writer
    ? `<li class="story-line typing">${avatarHTML(ctx.player(writer), 'sm')}<p><span class="muted">${writer === ctx.uid ? 'Your turn to write' : `${esc(ctx.name(writer))} is writing`}</span><span class="dots"><i></i><i></i><i></i></span></p></li>`
    : '';
  return `<ol class="story-board" data-story-board>${items || (writer ? '' : '<li class="story-empty muted">The page is still blank…</li>')}${typing}</ol>`;
}

export default {
  id: 'build-story',
  title: 'Build a Story',
  emoji: '📖',
  short: 'One sentence each, one ridiculous story. See where your group takes it!',
  description: 'Take turns adding one sentence to a group story. Every line appears on the board as soon as it\'s written, and the story gets sillier with every round.',
  category: 'Party',
  players: '2+',
  minPlayers: 2,
  duration: '10–25 min',
  accent: '#0ea5e9',
  featured: false,
  rules: [
    'Players take turns adding one sentence to the story. Everyone can see who is writing.',
    'Each new sentence appears under the last one, so the story builds up line by line.',
    'Every round each player writes once, and each round starts with a different player.',
    'After the last round the host can add one more round if the story isn\'t finished. No points: the story is the prize!'
  ],
  content: [],
  defaultRounds: 3,
  progressLabel: 'written',
  options: [
    { key: 'turnTime', label: 'Time per sentence', type: 'select', default: 60, choices: [[30, '30 seconds'], [60, '60 seconds'], [90, '90 seconds'], [0, 'No limit']] },
    { key: 'idea', label: 'Show an idea from the storyIdeas tab to start with', type: 'toggle', default: true }
  ],

  async makeRound(ctx) {
    const ids = ctx.players.map(p => p.id);
    if (!ids.length) return null;
    const prev = ctx.data || {};
    const story = storyOf(prev);
    const k = (ctx.round - 1) % ids.length;
    return {
      data: {
        order: [...ids.slice(k), ...ids.slice(0, k)],
        turnIdx: 0,
        turnAt: ctx.now(),
        story,
        n: story.length,
        idea: prev.idea || (ctx.options.idea !== false ? await randomIdea() : '')
      }
    };
  },

  // HOST, every second: add the current writer's sentence, or move on when their time is up.
  hostTick(ctx) {
    const d = ctx.data, order = d.order || [], i = d.turnIdx || 0;
    if (i >= order.length) return null;
    const who = order[i], n = d.n || 0, now = ctx.now();
    const v = ctx.votes[who];
    if (typeof v === 'string' && v.trim()) {
      return { [`story/${n}`]: { by: who, t: v.trim().slice(0, MAX), r: ctx.round }, n: n + 1, turnIdx: i + 1, turnAt: now };
    }
    const wait = Number(ctx.options.turnTime) || 0;
    const gone = !ctx.players.some(p => p.id === who);
    if (gone || (wait && now - (d.turnAt || 0) > wait * 1000)) {
      return { [`story/${n}`]: { by: who, skip: true, r: ctx.round }, n: n + 1, turnIdx: i + 1, turnAt: now };
    }
    return null;
  },

  eligible: ctx => ctx.data.order || [],
  ready: ctx => (ctx.data.turnIdx || 0) >= (ctx.data.order || []).length,
  key: ctx => String(ctx.game.total || ''),

  renderPlay(ctx) {
    const d = ctx.data, order = d.order || [], who = order[d.turnIdx || 0] || null;
    const lines = storyOf(d);
    const wrote = typeof ctx.myVote === 'string' && ctx.myVote.trim();
    const wait = Number(ctx.options.turnTime) || 0;
    const idea = d.idea && !lines.length ? `<p class="story-idea">💡 Idea to start: <strong>${esc(d.idea)}</strong></p>` : '';
    let action = '';
    if (who === ctx.uid && !wrote) {
      action = `
        <form class="story-form" data-story-form>
          <textarea name="answer" maxlength="${MAX}" rows="2" required placeholder="${lines.length ? 'Continue the story…' : 'Start the story…'}" aria-label="Your sentence"></textarea>
          <button class="btn btn-primary btn-block">✍️ Add to the story</button>
        </form>`;
    } else if (wrote) action = '<div class="locked-in">✓ Your line is in this round.</div>';
    const clock = wait && who ? `<p class="tiny muted center">${who === ctx.uid ? 'Your' : `${esc(ctx.name(who))}'s`} time: <span data-story-until="${(d.turnAt || 0) + wait * 1000}"></span>s</p>` : '';
    return `${idea}${boardHTML(ctx, lines, who)}${clock}${action}`;
  },

  bindPlay(ctx, el) {
    clearTimers();
    const board = el.querySelector('[data-story-board]');
    if (board) board.scrollTop = board.scrollHeight;
    const t = el.querySelector('[data-story-until]');
    if (t) {
      const at = Number(t.dataset.storyUntil);
      const tick = () => { t.textContent = Math.max(0, Math.ceil((at - ctx.now()) / 1000)); };
      tick();
      const id = setInterval(tick, 500);
      timers.push(() => clearInterval(id));
    }
    const form = el.querySelector('[data-story-form]');
    if (!form) return;
    const send = () => {
      const text = form.answer.value.trim().slice(0, MAX);
      if (!text) return;
      form.querySelector('button').disabled = true;
      ctx.vote(text);
    };
    form.addEventListener('submit', e => { e.preventDefault(); send(); });
    form.answer.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
  },

  reveal(ctx) {
    const added = storyOf(ctx.data).filter(l => l.r === ctx.round && !l.skip).length;
    return {
      result: { round: ctx.round },
      votesCast: 0,
      history: { emoji: '📖', text: `Round ${ctx.round}: ${added} new line${added === 1 ? '' : 's'}` }
    };
  },

  renderReveal(ctx) {
    const lines = storyOf(ctx.data);
    const more = ctx.isHost && ctx.isLast
      ? `<div class="center"><button type="button" class="btn btn-accent" data-story-more>➕ Add one more round</button></div>
         <p class="tiny muted center">Story not finished yet? Everyone gets one more sentence.</p>`
      : '';
    return `<h3 class="center">📖 ${ctx.isLast ? 'The story so far' : `End of round ${ctx.round}`}</h3>${boardHTML(ctx, lines, null)}${more}`;
  },

  bindReveal(ctx, el) {
    clearTimers();
    const board = el.querySelector('[data-story-board]');
    if (board) board.scrollTop = board.scrollHeight;
    el.querySelector('[data-story-more]')?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      const current = Number(ctx.game.total) || ctx.round;
      if (current >= 30) { toast('30 rounds is the maximum.', 'warn'); return; }
      btn.disabled = true;
      try {
        await ctx.session.updateSettings({ totalRounds: current + 1 });
        await db.update(ctx.session.path('game'), { total: current + 1 });
        toast('One more round added! Tap "Next round" to continue.', 'success');
      } catch {
        btn.disabled = false;
        toast("Couldn't add a round. Please try again.", 'error');
      }
    });
  },

  // Shown on the final screen under the winner area.
  finalExtra(ctx) {
    const lines = storyOf(ctx.game?.data).filter(l => !l.skip && l.t);
    if (!lines.length) return '';
    return `<div class="card story-final"><h3>📖 Your story</h3><p class="story-text">${lines.map(l => esc(l.t)).join(' ')}</p></div>`;
  }
};
