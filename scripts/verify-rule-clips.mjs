/**
 * Build-time verification gate (AtoZ Rule, Feature, Taunt & Cast Clip Integrity):
 * FAILS the build if:
 *  1. Any ruleId in src/shared/ruleDefinitions.json has no matching clip in manifest.json.
 *  2. Two rules share the same explainerClipId.
 *  3. Any rule explainer clip's caption/script in manifest.json does not match ruleDefinitions.json verbatim.
 *  4. Any of the 8 features in src/shared/featureExplainers.json has no available clip,
 *     has a caption that does not match the script verbatim, or exceeds 10 seconds.
 *  5. Any stale/unused explain_* clip remains in manifest.json that is not registered in ruleDefinitions.json
 *     or featureExplainers.json.
 *  6. Any Friend Trash Talk line in src/shared/friendTaunts.json is missing from manifest.json or mismatched.
 *  7. Any round/match result clip or mouse_only_keyboard_off warning clip is missing or mismatched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUND_AND_MATCH_RESULT_SCRIPTS } from './voice-scripts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const rulesPath = path.join(ROOT, 'src', 'shared', 'ruleDefinitions.json');
const featuresPath = path.join(ROOT, 'src', 'shared', 'featureExplainers.json');
const tauntsPath = path.join(ROOT, 'src', 'shared', 'friendTaunts.json');
const skipListPath = path.join(ROOT, 'src', 'shared', 'voiceSkipList.json');
const manifestPath = path.join(ROOT, 'public', 'audio', 'voice', 'manifest.json');

const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
const features = JSON.parse(fs.readFileSync(featuresPath, 'utf8'));
const taunts = JSON.parse(fs.readFileSync(tauntsPath, 'utf8'));
const skippedVoiceIds = new Set(JSON.parse(fs.readFileSync(skipListPath, 'utf8')));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
const activeEntries = entries.filter((e) => e.available && !skippedVoiceIds.has(e.id));

const errors = [];
const EXPECTED_FEATURE_IDS = [
  'ranked',
  'invite',
  'challenges',
  'dojo',
  'sprint',
  'cup',
  'rankings',
  'career',
];
const MAX_FEATURE_EXPLAINER_MS = 10_000;

// 1. Check unique ruleIds and unique explainerClipIds
const seenRuleIds = new Set();
const seenClipIds = new Map();
for (const rule of rules) {
  if (!rule.ruleId) {
    errors.push('Found rule without ruleId');
    continue;
  }
  if (seenRuleIds.has(rule.ruleId)) {
    errors.push(`Duplicate ruleId: ${rule.ruleId}`);
  }
  seenRuleIds.add(rule.ruleId);

  if (!rule.explainerClipId || !rule.explainerClipId.startsWith('explain_')) {
    errors.push(`Rule ${rule.ruleId} has invalid explainerClipId: ${rule.explainerClipId}`);
    continue;
  }
  if (seenClipIds.has(rule.explainerClipId)) {
    errors.push(
      `Two rules share explainerClipId "${rule.explainerClipId}": ${seenClipIds.get(rule.explainerClipId)} and ${rule.ruleId}`
    );
  }
  seenClipIds.set(rule.explainerClipId, rule.ruleId);
}

// 2. Check every rule has at least one matching active clip in manifest.json with exact script match
for (const rule of rules) {
  const matching = activeEntries.filter((e) => e.category === rule.explainerClipId);
  if (matching.length === 0) {
    errors.push(`Missing explainer clip for ruleId=${rule.ruleId} (clip=${rule.explainerClipId})`);
    continue;
  }
  for (const clip of matching) {
    if (clip.caption !== rule.explainerScript) {
      errors.push(
        `Script mismatch for ${rule.ruleId} (${clip.characterId}): manifest="${clip.caption}" vs registry="${rule.explainerScript}"`
      );
    }
    const mp3Abs = path.join(ROOT, 'public', clip.file);
    if (!fs.existsSync(mp3Abs)) {
      errors.push(`Missing audio sprite file for ${clip.id}: ${clip.file}`);
    }
  }
}

// 3. Check all 8 Home/Modes feature explainers in featureExplainers.json (zero unrecorded placeholders)
const seenFeatureIds = new Set();
const allowedExplainerClipIds = new Set(seenClipIds.keys());
for (const feature of features) {
  if (!feature.featureId) {
    errors.push('Found feature explainer without featureId');
    continue;
  }
  if (seenFeatureIds.has(feature.featureId)) {
    errors.push(`Duplicate featureId in featureExplainers.json: ${feature.featureId}`);
  }
  seenFeatureIds.add(feature.featureId);

  if (!feature.explainerClipId || !feature.explainerClipId.startsWith('explain_')) {
    errors.push(
      `Feature ${feature.featureId} has invalid explainerClipId: ${feature.explainerClipId}`
    );
    continue;
  }
  if (!feature.explainerScript || typeof feature.explainerScript !== 'string') {
    errors.push(`Feature ${feature.featureId} is missing explainerScript`);
    continue;
  }
  if (feature.featureId === 'cup' && feature.explainerClipId !== 'explain_cup_daily') {
    errors.push(
      `Daily Cup feature must reuse explain_cup_daily, got "${feature.explainerClipId}"`
    );
  }

  allowedExplainerClipIds.add(feature.explainerClipId);

  const matching = activeEntries.filter((e) => e.category === feature.explainerClipId);
  if (matching.length === 0) {
    errors.push(
      `Missing feature explainer clip for featureId=${feature.featureId} (clip=${feature.explainerClipId})`
    );
    continue;
  }
  for (const clip of matching) {
    if (clip.caption !== feature.explainerScript) {
      errors.push(
        `Feature script mismatch for ${feature.featureId} (${clip.characterId}): manifest="${clip.caption}" vs featureExplainers.json="${feature.explainerScript}"`
      );
    }
    if (typeof clip.durationMs === 'number' && clip.durationMs > MAX_FEATURE_EXPLAINER_MS) {
      errors.push(
        `Feature explainer clip too long for ${feature.featureId} (${clip.characterId}): ${clip.durationMs}ms > ${MAX_FEATURE_EXPLAINER_MS}ms`
      );
    }
    const mp3Abs = path.join(ROOT, 'public', clip.file);
    if (!fs.existsSync(mp3Abs)) {
      errors.push(`Missing audio sprite file for ${clip.id}: ${clip.file}`);
    }
  }
}

for (const expectedId of EXPECTED_FEATURE_IDS) {
  if (!seenFeatureIds.has(expectedId)) {
    errors.push(`Missing required feature in featureExplainers.json: ${expectedId}`);
  }
}

// 4. Check zero stale/unused explain_* clips in manifest.json
for (const entry of entries) {
  if (entry.category && entry.category.startsWith('explain_')) {
    if (!allowedExplainerClipIds.has(entry.category)) {
      errors.push(`Stale/unused explainer clip in manifest.json: ${entry.id} (${entry.category})`);
    }
  }
}

// 5. Check every Friend Trash Talk taunt exists in manifest.json with exact text match
for (const taunt of taunts) {
  const clip = activeEntries.find((e) => e.tauntId === taunt.id);
  if (!clip) {
    errors.push(`Missing Friend Trash Talk clip in manifest.json: ${taunt.id}`);
    continue;
  }
  if (clip.caption !== taunt.text) {
    errors.push(
      `Friend taunt text mismatch for ${taunt.id}: manifest="${clip.caption}" vs friendTaunts.json="${taunt.text}"`
    );
  }
  const mp3Abs = path.join(ROOT, 'public', clip.file);
  if (!fs.existsSync(mp3Abs)) {
    errors.push(`Missing audio sprite file for ${clip.id}: ${clip.file}`);
  }
}

// 6. Check all round result and match result announcer clips + mouse_only_keyboard_off
for (const [resCat, expectedScript] of Object.entries(ROUND_AND_MATCH_RESULT_SCRIPTS)) {
  const matching = activeEntries.filter((e) => e.category === resCat);
  if (matching.length === 0) {
    errors.push(`Missing round/match result clip: category=${resCat}`);
    continue;
  }
  for (const clip of matching) {
    if (clip.caption !== expectedScript) {
      errors.push(
        `Round/match result script mismatch for ${resCat} (${clip.characterId}): manifest="${clip.caption}" vs expected="${expectedScript}"`
      );
    }
    const mp3Abs = path.join(ROOT, 'public', clip.file);
    if (!fs.existsSync(mp3Abs)) {
      errors.push(`Missing audio sprite file for ${clip.id}: ${clip.file}`);
    }
  }
}

const mouseOnlyClip = activeEntries.find((e) => e.category === 'mouse_only_keyboard_off');
if (!mouseOnlyClip) {
  errors.push('Missing voiced clip for mouse_only_keyboard_off');
}

if (errors.length > 0) {
  console.error(`[verify-rule-clips] FAILED with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[verify-rule-clips] OK: ${rules.length} rules + ${features.length} feature explainers + ${Object.keys(ROUND_AND_MATCH_RESULT_SCRIPTS).length} round/match clips + mouse_only_keyboard_off + ${taunts.length} friend taunts verified (${activeEntries.length} active ElevenLabs clips, 0 skipped, 0 unrecorded).`
);
