// Reference and wrong solutions for lib/tiers/patternProblems.ts. Test-only, so the app never ships them.
export const PATTERN_RIGHT: Record<string, string> = {
  tally_votes: `function tally_votes(votes) {
    const out = {};
    for (const v of votes) out[v] = (out[v] || 0) + 1;
    return out;
  }`,
  first_repeat: `function first_repeat(badges) {
    const seen = new Set();
    for (const b of badges) {
      if (seen.has(b)) return b;
      seen.add(b);
    }
    return "";
  }`,
  biggest_twin_group: `function biggest_twin_group(schedules) {
    const groups = new Map();
    for (const [name, courses] of schedules) {
      const key = JSON.stringify([...new Set(courses)].sort());
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(name);
    }
    let best = [];
    for (const g of groups.values()) {
      g.sort();
      if (g.length > best.length || (g.length === best.length && g[0] < best[0])) best = g;
    }
    return best;
  }`,
  merge_queues: `function merge_queues(a, b) {
    const out = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length) out.push(a[i] <= b[j] ? a[i++] : b[j++]);
    return out.concat(a.slice(i), b.slice(j));
  }`,
  shared_slots: `function shared_slots(a, b) {
    const out = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] < b[j]) i++;
      else if (a[i] > b[j]) j++;
      else {
        if (out[out.length - 1] !== a[i]) out.push(a[i]);
        i++;
        j++;
      }
    }
    return out;
  }`,
  overlap_minutes: `function overlap_minutes(a, b) {
    let total = 0, i = 0, j = 0;
    while (i < a.length && j < b.length) {
      total += Math.max(0, Math.min(a[i][1], b[j][1]) - Math.max(a[i][0], b[j][0]));
      if (a[i][1] < b[j][1]) i++;
      else j++;
    }
    return total;
  }`,
  busiest_three_days: `function busiest_three_days(visits) {
    let sum = visits[0] + visits[1] + visits[2];
    let best = sum;
    for (let i = 3; i < visits.length; i++) {
      sum += visits[i] - visits[i - 3];
      best = Math.max(best, sum);
    }
    return best;
  }`,
  count_fresh_blocks: `function count_fresh_blocks(songs, k) {
    const counts = new Map();
    let fresh = 0;
    for (let i = 0; i < songs.length; i++) {
      counts.set(songs[i], (counts.get(songs[i]) || 0) + 1);
      if (i >= k) {
        const old = songs[i - k];
        counts.set(old, counts.get(old) - 1);
        if (!counts.get(old)) counts.delete(old);
      }
      if (i >= k - 1 && counts.size === k) fresh++;
    }
    return fresh;
  }`,
  longest_watch_run: `function longest_watch_run(videos, minutes) {
    let left = 0, sum = 0, best = 0;
    for (let right = 0; right < videos.length; right++) {
      sum += videos[right];
      while (sum > minutes) sum -= videos[left++];
      best = Math.max(best, right - left + 1);
    }
    return best;
  }`,
  apply_undo: `function apply_undo(actions) {
    const out = [];
    for (const a of actions) {
      if (a === "undo") out.pop();
      else out.push(a);
    }
    return out;
  }`,
  cleanup_in_order: `function cleanup_in_order(steps) {
    const open = [];
    for (const step of steps) {
      const [verb, item] = step.split(" ");
      if (verb === "open") open.push(item);
      else if (open.pop() !== item) return false;
    }
    return open.length === 0;
  }`,
  focus_minutes: `function focus_minutes(events) {
    const out = {};
    const running = [];
    let last = 0;
    for (const [kind, task, time] of events) {
      if (running.length) {
        const top = running[running.length - 1];
        out[top] = (out[top] || 0) + time - last;
      }
      last = time;
      if (kind === "start") {
        running.push(task);
        out[task] = out[task] || 0;
      } else running.pop();
    }
    return out;
  }`,
  halving_guesses: `function halving_guesses(n, secret) {
    const out = [];
    let low = 1, high = n;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      out.push(mid);
      if (mid === secret) break;
      if (mid < secret) low = mid + 1;
      else high = mid - 1;
    }
    return out;
  }`,
  first_day_reaching: `function first_day_reaching(totals, goal) {
    let low = 0, high = totals.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (totals[mid] >= goal) high = mid;
      else low = mid + 1;
    }
    return low < totals.length ? low : -1;
  }`,
  shortest_help_session: `function shortest_help_session(paces, students) {
    let low = 0, high = Math.min(...paces) * students;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const helped = paces.reduce((n, p) => n + Math.floor(mid / p), 0);
      if (helped >= students) high = mid;
      else low = mid + 1;
    }
    return low;
  }`,
};

// Plausible beginner mistakes: each must fail at least one hidden test.
export const PATTERN_WRONG: Record<string, string> = {
  tally_votes: `function tally_votes(votes) {
    const out = {};
    for (const v of votes) out[v] = 1;
    return out;
  }`,
  first_repeat: `function first_repeat(badges) {
    for (let i = 0; i < badges.length; i++) if (badges.indexOf(badges[i], i + 1) >= 0) return badges[i];
    return "";
  }`,
  biggest_twin_group: `function biggest_twin_group(schedules) {
    const groups = new Map();
    for (const [name, courses] of schedules) {
      const key = courses.join("|");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(name);
    }
    return [...groups.values()].sort((a, b) => b.length - a.length)[0]?.sort() ?? [];
  }`,
  merge_queues: `function merge_queues(a, b) {
    const out = [];
    let i = 0, j = 0;
    while (i < a.length && j < b.length) out.push(a[i] <= b[j] ? a[i++] : b[j++]);
    return out;
  }`,
  shared_slots: `function shared_slots(a, b) { return a.filter((x) => b.includes(x)); }`,
  overlap_minutes: `function overlap_minutes(a, b) {
    let total = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) total += Math.max(0, Math.min(a[i][1], b[i][1]) - Math.max(a[i][0], b[i][0]));
    return total;
  }`,
  busiest_three_days: `function busiest_three_days(visits) {
    let best = 0;
    for (let i = 0; i + 3 < visits.length; i++) best = Math.max(best, visits[i] + visits[i + 1] + visits[i + 2]);
    return best;
  }`,
  count_fresh_blocks: `function count_fresh_blocks(songs, k) {
    let fresh = 0;
    for (let i = 0; i + k <= songs.length; i += k) if (new Set(songs.slice(i, i + k)).size === k) fresh++;
    return fresh;
  }`,
  longest_watch_run: `function longest_watch_run(videos, minutes) {
    let sum = 0, count = 0;
    for (const v of [...videos].sort((a, b) => a - b)) if (sum + v <= minutes) { sum += v; count++; }
    return count;
  }`,
  apply_undo: `function apply_undo(actions) {
    const n = actions.filter((a) => a === "undo").length;
    const words = actions.filter((a) => a !== "undo");
    return words.slice(0, Math.max(0, words.length - n));
  }`,
  cleanup_in_order: `function cleanup_in_order(steps) {
    return steps.filter((s) => s.startsWith("open ")).length * 2 === steps.length;
  }`,
  focus_minutes: `function focus_minutes(events) {
    const out = {}, began = {};
    for (const [kind, task, time] of events) {
      if (kind === "start") began[task] = time;
      else out[task] = (out[task] || 0) + time - began[task];
    }
    return out;
  }`,
  halving_guesses: `function halving_guesses(n, secret) {
    const out = [];
    let low = 1, high = n;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      out.push(mid);
      if (mid === secret) break;
      if (mid < secret) low = mid + 1;
      else high = mid - 1;
    }
    return out;
  }`,
  first_day_reaching: `function first_day_reaching(totals, goal) { return totals.indexOf(goal); }`,
  shortest_help_session: `function shortest_help_session(paces, students) {
    return Math.ceil(students / paces.length) * Math.min(...paces);
  }`,
};
