import { memberExtreme, memberStations } from './diagram';
import { memberEnds } from './frame';
import type { LoadResult, Model } from './types';

export type MemberNameStrategy = 'pattern' | 'force';
export interface MemberNameSuggestion { member: string; name: string; reason: string }

const q = (value: number) => Math.round(value * 1e6) / 1e6;
const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 12) || 'L';

function storyToken(model: Model, z: number) {
  const story = model.meta?.stories?.find((item) => Math.abs(item.z - z) < 1e-6);
  return safe(story?.name ?? `Z${q(z)}`);
}

/**
 * Suggests compact, deterministic beam labels. Pattern labels keep every span on a
 * continuous physical line visually related. Force labels classify beams by the
 * selected result's governing local-force demand before numbering them.
 */
export function suggestMemberNames(model: Model, strategy: MemberNameStrategy, result?: LoadResult | null): MemberNameSuggestion[] {
  const nodes = new Map(model.nodes.map((node) => [node.id, node]));
  const beams = model.members.filter((member) => member.kind !== 'column' && member.kind !== 'brace');
  const records = beams.map((member) => {
    const [a, b] = memberEnds(nodes.get(member.i)!, nodes.get(member.j)!, member.offset);
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const horizontal = Math.hypot(dx, dy);
    const dir = Math.abs(dx) >= Math.abs(dy) ? 'X' : 'Y';
    const along = dir === 'X' ? (a[0] + b[0]) / 2 : (a[1] + b[1]) / 2;
    const across = dir === 'X' ? (a[1] + b[1]) / 2 : (a[0] + b[0]) / 2;
    const z = Math.max(a[2], b[2]);
    return { member, a, b, dir, along, across, z, horizontal };
  });
  if (strategy === 'force' && result) {
    const demanded = records.map((record) => {
      let score = 0;
      try {
        const st = memberStations(model, result, record.member.id, 31, false);
        // Convert shear and axial force to equivalent moment scales so that one
        // force component cannot silently dominate the classification.
        score = memberExtreme(st, 'M3').absMax + memberExtreme(st, 'M2').absMax
          + record.horizontal * (memberExtreme(st, 'V2').absMax + memberExtreme(st, 'V3').absMax) / 4
          + record.horizontal * memberExtreme(st, 'N').absMax / 20 + memberExtreme(st, 'T').absMax;
      } catch { /* result may not contain a newly drawn member */ }
      return { ...record, score };
    });
    const max = Math.max(0, ...demanded.map((item) => item.score));
    const buckets = new Map<string, typeof demanded>();
    for (const item of demanded) {
      const ratio = max > 0 ? item.score / max : 0;
      const band = ratio >= 0.67 ? 'H' : ratio >= 0.34 ? 'M' : 'L';
      const key = `${item.dir}-${storyToken(model, item.z)}-${band}`;
      const list = buckets.get(key);
      if (list) list.push(item); else buckets.set(key, [item]);
    }
    const output: MemberNameSuggestion[] = [];
    for (const [key, list] of [...buckets].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) {
      list.sort((a, b) => b.score - a.score || a.across - b.across || a.along - b.along || a.member.id.localeCompare(b.member.id, undefined, { numeric: true }));
      list.forEach((item, index) => output.push({ member: item.member.id, name: `B${key}-${String(index + 1).padStart(2, '0')}`, reason: `แรงรวมระดับ ${key.at(-1)} · ${result.id}` }));
    }
    return output;
  }

  const lines = new Map<string, typeof records>();
  for (const item of records) {
    const key = `${storyToken(model, item.z)}|${item.dir}|${q(item.across)}|${item.member.section}`;
    const list = lines.get(key);
    if (list) list.push(item); else lines.set(key, [item]);
  }
  const output: MemberNameSuggestion[] = [];
  const ordered = [...lines.entries()].sort(([, a], [, b]) => a[0].z - b[0].z || a[0].dir.localeCompare(b[0].dir) || a[0].across - b[0].across || a[0].member.section.localeCompare(b[0].member.section));
  const count = new Map<string, number>();
  for (const [, list] of ordered) {
    list.sort((a, b) => a.along - b.along || a.member.id.localeCompare(b.member.id, undefined, { numeric: true }));
    const first = list[0];
    const family = `${first.dir}-${storyToken(model, first.z)}`;
    const line = (count.get(family) ?? 0) + 1;
    count.set(family, line);
    const base = `B${family}-${String(line).padStart(2, '0')}`;
    list.forEach((item, index) => output.push({ member: item.member.id, name: list.length > 1 ? `${base}.${String(index + 1).padStart(2, '0')}` : base, reason: `แนวคานต่อเนื่อง ${first.dir} · ${storyToken(model, first.z)}` }));
  }
  return output;
}
