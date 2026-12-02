// ──────────────────────────────────────────────
// appstyle.js — panneau Réglages d'affichage (fonctionnalité admin) : application des réglages + interface.
// Chargé SEULEMENT à l'ouverture du panneau (cf _asLoadPanel dans app.js) : avant, rien n'est chargé ni calculé.
// Ses styles sont dans appstyle.css (version AS_CSS_VERSION ci-dessous, à incrémenter à chaque modif de
// appstyle.css ; la version de ce fichier-ci est AS_PANEL_SCRIPT dans app.js).
// ──────────────────────────────────────────────
const AS_CSS_VERSION = 2;
(function () {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = 'appstyle.css?v=' + AS_CSS_VERSION;
  document.head.appendChild(l);
})();

// ── Fonctionnement et application des réglages ──
// Réglages TEMPORAIRES (décision utilisateur 2026-12-02) : ils s'appliquent en direct pendant la session, pour l'admin
// seul, et disparaissent au rechargement de la page — l'admin retrouve alors le CSS d'origine comme tout le monde,
// sans aucun calcul. Rien n'est gardé en cache ni écouté. Seuls les setups sont enregistrés (Firebase `appStyle`,
// écriture réservée à l'admin) :
//   setups     : {<id>: {name, savedAt, data}}  — data = { vars, rules, edits, icons, css, fonts }
//     vars  : {'--bg': '#000'}                         variables de :root
//     rules : {<id>: {sel, label, order, deep, props}} réglages forcés (de groupe ou d'un élément précis)
//     edits : {<id>: {sel, media, n, props}}           modifications EN PLACE d'une règle de style.css
//     icons : {'nom-lucide': 'NomRemplacant'}          dessin d'une icône Lucide remplacé partout
//   autoBackup : {savedAt, data} — réglages en cours sauvegardés automatiquement avant un chargement / une réinitialisation
//   sessions   : {<id du chargement de page>: {savedAt, data}} — état en cours enregistré en continu (cf _asSaveSession),
//                pour le retrouver après une fermeture accidentelle ; jamais réappliqué tout seul (onglet Setups > Charger)
// Un setup devient définitif (pour tout le monde) quand Claude l'intègre au CSS d'origine (« intègre le setup X »).
// Trois mécanismes d'application :
// - vars/rules/css/fonts → CSS généré dans <style id="lm-app-style">. Chaque sélecteur reçoit
//   :not(#as-panel):not(#as-panel *) : le panneau n'est jamais touché, et ce :not ajoute la spécificité de 2 id qui,
//   avec !important, passe devant tout (y compris le texte blanc des boutons, la police et la graisse imposés par
//   style.css). Revers : un réglage forcé écrase aussi les états (survol, cochée…) — pour ceux-là, passer par edits.
//   Police et graisse : style.css les impose à tous les éléments (*), donc aussi appliquées au contenu.
// - edits → la règle de style.css elle-même est modifiée (CSSOM) : cascade et états inchangés. Règle identifiée par
//   media + sélecteur + n-ième occurrence (id = hash) ; valeur d'origine restaurée depuis le cssText capturé avant
//   toute modif.
// - icons → contenu des <svg class="lucide"> concernés remplacé (MutationObserver pour les icônes créées plus
//   tard, seulement tant qu'un remplacement est actif), original gardé pour la restauration.
const AS_EXCL = ':not(#as-panel):not(#as-panel *)';
// Appliqués aussi à tout le contenu de l'élément (sinon un sous-élément qui a sa propre valeur ne changerait pas,
// ex. le texte d'une case ou d'un bouton) — alignement, italique, majuscules ajoutés le 2026-12-02.
const AS_ALWAYS_DEEP = ['font-family', 'font-weight', 'text-align', 'font-style', 'text-transform'];
let _asCur = { base: 0, vars: {}, rules: {}, edits: {}, icons: {}, css: '', fonts: '' };
let _asCommittedJSON = null;  // dernier état validé (empreinte stable), base de "Annuler" — posé après _asStable
let _asUndo = [];             // empreintes des états précédents
let _asPreviewOff = false;
const _asRef = () => window._db.ref('appStyle');
function _asStable(x) {
  if (x && typeof x === 'object') return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + _asStable(x[k])).join(',') + '}';
  return JSON.stringify(x === undefined ? null : x);
}
const _asObj = v => (v && typeof v === 'object') ? Object.assign({}, v) : {};
const _asStr = v => typeof v === 'string' ? v : '';
function _asNormalize(v) {
  v = (v && typeof v === 'object') ? v : {};
  const rules = {}, edits = {}, icons = {};
  for (const id in _asObj(v.rules)) {
    const r = v.rules[id];
    if (!r || typeof r !== 'object') continue;
    rules[id] = { sel: _asStr(r.sel), label: _asStr(r.label), order: +r.order || 0, deep: !!r.deep, props: _asObj(r.props) };
  }
  for (const id in _asObj(v.edits)) {
    const e = v.edits[id];
    if (!e || typeof e !== 'object') continue;
    edits[id] = { sel: _asStr(e.sel), media: _asStr(e.media), n: +e.n || 1, props: _asObj(e.props) };
  }
  for (const k in _asObj(v.icons)) if (typeof v.icons[k] === 'string') icons[k] = v.icons[k];
  return { base: +v.base || 0, vars: _asObj(v.vars), rules, edits, icons, css: _asStr(v.css), fonts: _asStr(v.fonts) };
}
// Retire les valeurs vides (Firebase les supprimerait de toute façon).
function _asPrune(cur) {
  const empty = v => String(v == null ? '' : v).trim() === '';
  for (const k in cur.vars) if (empty(cur.vars[k])) delete cur.vars[k];
  for (const k in cur.icons) if (empty(cur.icons[k])) delete cur.icons[k];
  for (const id in cur.rules) {
    const p = cur.rules[id].props;
    for (const k in p) if (empty(p[k])) delete p[k];
  }
  for (const id in cur.edits) {
    const p = cur.edits[id].props;
    for (const k in p) if (empty(p[k])) delete p[k];
    if (!Object.keys(p).length) delete cur.edits[id];
  }
}
function _asSortedRules(cur) {
  return Object.keys(cur.rules).map(id => Object.assign({ id }, cur.rules[id])).sort((a, b) => a.order - b.order);
}

// ── Sélecteurs ──
function _asSplitTop(sel) {
  const out = [];
  let depth = 0, cur = '', q = null;
  for (const ch of sel) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
// Position d'un pseudo-élément (::before, :after…) en fin de sélecteur, -1 sinon.
function _asPseudoElIdx(part) {
  let depth = 0;
  for (let i = 0; i < part.length; i++) {
    const c = part[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && c === ':' && part[i + 1] === ':') return i;
  }
  const m = /:(before|after|first-line|first-letter)\s*$/i.exec(part);
  return m ? m.index : -1;
}
function _asScopeSel(sel, deepSuffix) {
  return _asSplitTop(sel).map(p => {
    const i = _asPseudoElIdx(p);
    if (deepSuffix) return i >= 0 ? null : p + deepSuffix + AS_EXCL;
    return i < 0 ? p + AS_EXCL : p.slice(0, i) + AS_EXCL + p.slice(i);
  }).filter(Boolean).join(',\n');
}
const _asCleanVal = v => String(v == null ? '' : v).replace(/!important/gi, '').replace(/[{};]/g, '').trim();
const _asCleanSel = s => String(s || '').replace(/[{}]/g, '').trim();
// ── Génération du CSS (vars, règles générales, CSS libre) ──
function _asBuildCss(cur) {
  let out = '';
  (cur.fonts || '').split(',').map(s => s.trim()).filter(Boolean).forEach(f => {
    out += "@import url('https://fonts.googleapis.com/css2?family=" + encodeURIComponent(f).replace(/%20/g, '+') + "&display=swap');\n";
  });
  const vars = Object.keys(cur.vars).filter(k => /^--[\w-]+$/.test(k) && _asCleanVal(cur.vars[k]) !== '');
  if (vars.length) out += ':root {\n' + vars.map(k => '  ' + k + ': ' + _asCleanVal(cur.vars[k]) + ' !important;').join('\n') + '\n}\n';
  _asSortedRules(cur).forEach(r => {
    const sel = _asCleanSel(r.sel);
    const props = Object.keys(r.props).filter(p => /^-{0,2}[a-zA-Z][\w-]*$/.test(p) && _asCleanVal(r.props[p]) !== '');
    if (!sel || !props.length) return;
    const decl = ps => ps.map(p => '  ' + p + ': ' + _asCleanVal(r.props[p]) + ' !important;').join('\n');
    out += _asScopeSel(sel, '') + ' {\n' + decl(props) + '\n}\n';
    const deepAll = props.filter(p => AS_ALWAYS_DEEP.includes(p));
    if (deepAll.length) { const s = _asScopeSel(sel, ' *'); if (s) out += s + ' {\n' + decl(deepAll) + '\n}\n'; }
    if (r.deep && props.includes('color')) { const s = _asScopeSel(sel, ' *:not(svg):not(svg *)'); if (s) out += s + ' {\n' + decl(['color']) + '\n}\n'; }
  });
  if (cur.css.trim()) out += '/* CSS libre */\n' + cur.css + '\n';
  return out;
}

// ── Règles de style.css modifiées sur place ──
let _asRuleIndex = null;   // [{rule, sel, media, n, id, orig}] dans l'ordre de style.css
let _asRuleMap = null;     // id → entrée
const _asEditedRules = new Set();
function _asHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return 'e' + h.toString(36) + s.length.toString(36);
}
function _asIndexRules() {
  if (_asRuleIndex) return _asRuleIndex;
  const sh = [...document.styleSheets].find(s => s.href && /\/style\.css(\?|$)/.test(s.href));
  let top;
  try { top = sh && sh.cssRules; } catch (e) { top = null; }
  if (!top) return [];
  const out = [], counts = {};
  const walk = (rules, media) => {
    for (const r of rules) {
      if (r.selectorText !== undefined && r.style) {
        const k = media + '|' + r.selectorText;
        const n = counts[k] = (counts[k] || 0) + 1;
        out.push({ rule: r, sel: r.selectorText, media, n, id: _asHash(k + '|' + n), orig: r.style.cssText });
      } else if (r.cssRules && (r.conditionText !== undefined || r.media)) {
        const cond = r.conditionText !== undefined ? r.conditionText : r.media.mediaText;
        walk(r.cssRules, media ? media + ' and ' + cond : cond);
      }
    }
  };
  walk(top, '');
  _asRuleIndex = out;
  _asRuleMap = new Map(out.map(en => [en.id, en]));
  return out;
}
function _asRuleById(id) { _asIndexRules(); return _asRuleMap ? _asRuleMap.get(id) : null; }
function _asApplyEdits() {
  if (!_asEditedRules.size && !Object.keys(_asCur.edits).length) return;
  if (!_asIndexRules().length) return;
  _asEditedRules.forEach(en => { en.rule.style.cssText = en.orig; });
  _asEditedRules.clear();
  if (_asPreviewOff) return;
  for (const id in _asCur.edits) {
    const en = _asRuleById(id);
    if (!en) continue;
    const props = _asCur.edits[id].props;
    for (const p in props) {
      let v = String(props[p] == null ? '' : props[p]).trim();
      if (!v || !/^-{0,2}[a-zA-Z][\w-]*$/.test(p)) continue;
      // Priorité d'origine gardée (sinon les états perdraient face à la base) ; "!important" tapé = forcer.
      const prio = /!important\s*$/i.test(v) ? 'important' : en.rule.style.getPropertyPriority(p);
      v = _asCleanVal(v);
      if (!v) continue;
      en.rule.style.setProperty(p, v, prio);
      _asEditedRules.add(en);
    }
  }
}
// ── Icônes Lucide ──
function _asIconKey(s) {
  s = String(s || '').trim();
  if (!s || !window.lucide || !lucide.icons) return '';
  if (lucide.icons[s]) return s;
  const p = s.split(/[-_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
  return lucide.icons[p] ? p : '';
}
function _asIconNode(s) {
  const k = _asIconKey(s);
  if (!k) return null;
  let ic = lucide.icons[k];
  if (Array.isArray(ic) && typeof ic[0] === 'string') ic = ic[2] || []; // ancien format ['svg', attrs, enfants]
  return Array.isArray(ic) ? ic : null;
}
function _asIconInner(s) {
  const kids = _asIconNode(s);
  if (!kids) return '';
  return kids.map(([tag, attrs]) => '<' + tag + Object.keys(attrs || {}).map(k => ' ' + k + '="' + _asEsc(attrs[k]) + '"').join('') + '></' + tag + '>').join('');
}
function _asIconNameOf(svg) {
  const a = svg.getAttribute('data-lucide');
  if (a) return a;
  const c = [...svg.classList].find(x => x.startsWith('lucide-') && x !== 'lucide-icon');
  return c ? c.slice(7) : '';
}
const _asIconOrig = new WeakMap();
let _asIconsApplied = '{}';
let _asIconObs = null;
function _asSwapIconsIn(root) {
  const map = _asPreviewOff ? {} : _asCur.icons;
  const list = root.matches && root.matches('svg.lucide') ? [root] : (root.querySelectorAll ? root.querySelectorAll('svg.lucide') : []);
  list.forEach(svg => {
    if (svg.closest('#as-panel')) return;
    const target = map[_asIconNameOf(svg)];
    if (target) {
      if (svg.dataset.asIcon === target) return;
      const inner = _asIconInner(target);
      if (!inner) return;
      if (!_asIconOrig.has(svg)) _asIconOrig.set(svg, svg.innerHTML);
      svg.innerHTML = inner;
      svg.dataset.asIcon = target;
    } else if (_asIconOrig.has(svg)) {
      svg.innerHTML = _asIconOrig.get(svg);
      _asIconOrig.delete(svg);
      delete svg.dataset.asIcon;
    }
  });
}
function _asApplyIcons(force) {
  const map = _asPreviewOff ? {} : _asCur.icons;
  const json = _asStable(map);
  if (!force && json === _asIconsApplied) return;
  _asIconsApplied = json;
  _asSwapIconsIn(document.documentElement);
  const active = Object.keys(map).length > 0;
  if (active && !_asIconObs) {
    _asIconObs = new MutationObserver(muts => {
      muts.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) _asSwapIconsIn(n); }));
    });
    _asIconObs.observe(document.documentElement, { childList: true, subtree: true });
  } else if (!active && _asIconObs) {
    _asIconObs.disconnect();
    _asIconObs = null;
  }
}
function _asApply() {
  const css = _asBuildCss(_asCur);
  let el = document.getElementById('lm-app-style');
  if (!el && css) { el = document.createElement('style'); el.id = 'lm-app-style'; document.head.appendChild(el); }
  if (el) {
    if (el.textContent !== css) el.textContent = css;
    el.disabled = _asPreviewOff;
  }
  _asApplyEdits();
  _asApplyIcons(false);
}
// Apparence d'origine (déconnexion, ou « Tout réinitialiser »).
function _asResetLocal() {
  _asCur = _asNormalize(null);
  _asCommittedJSON = _asStable(_asCur);
  _asUndo = [];
  _asPreviewOff = false;
  _asApply();
}
_asCommittedJSON = _asStable(_asCur);

// ── Interface du panneau ──

const AS_STATE_RE = /:(hover|active|focus-visible|focus-within|focus|visited|target)(?![\w-])/g;
const AS_PROPS = [
  ['Texte', [
    ['color', 'Couleur du texte', 'color'],
    ['font-family', 'Police', 'font'],
    ['font-size', 'Taille du texte', 'range:6:72:1:px'],
    ['font-weight', 'Graisse (gras)', 'range:100:900:100:'],
    ['font-style', 'Italique', ''],
    ['text-transform', 'Majuscules / minuscules', ''],
    ['text-decoration', 'Soulignement', ''],
    ['letter-spacing', 'Espacement des lettres', 'range:-3:15:0.5:px'],
    ['line-height', 'Hauteur de ligne', 'range:0.8:3:0.05:'],
    ['text-align', 'Alignement du texte', ''],
    ['white-space', 'Retour à la ligne', ''],
    ['text-shadow', 'Ombre du texte', ''],
  ]],
  ['Fond et opacité', [
    ['background-color', 'Couleur de fond', 'color'],
    ['background', 'Fond (couleur ou dégradé)', ''],
    ['opacity', 'Opacité', 'range:0:1:0.05:'],
  ]],
  ['Bordure', [
    ['border-color', 'Couleur de bordure', 'color'],
    ['border-width', 'Épaisseur de bordure', 'range:0:12:1:px'],
    ['border-style', 'Style de bordure', ''],
    ['border-radius', 'Arrondi des coins', 'range:0:50:1:px'],
    ['outline', 'Contour', ''],
    ['box-shadow', 'Ombre / halo', ''],
  ]],
  ['Icônes (SVG)', [
    ['stroke', 'Couleur du trait', 'color'],
    ['fill', 'Remplissage', 'color'],
    ['stroke-width', 'Épaisseur du trait', 'range:0.25:4:0.25:'],
  ]],
  ['Taille et espacement', [
    ['width', 'Largeur', 'range:0:1200:1:px'],
    ['height', 'Hauteur', 'range:0:1000:1:px'],
    ['min-width', 'Largeur minimum', ''],
    ['max-width', 'Largeur maximum', ''],
    ['min-height', 'Hauteur minimum', ''],
    ['max-height', 'Hauteur maximum', ''],
    ['padding', 'Marge intérieure', 'range:0:60:1:px'],
    ['margin', 'Marge extérieure', 'range:0:60:1:px'],
    ['gap', 'Espace entre éléments', 'range:0:60:1:px'],
  ]],
  ['Effets', [
    ['filter', 'Filtre (luminosité, flou…)', ''],
    ['transform', 'Taille, rotation, décalage', ''],
    ['transition', 'Animation des changements', ''],
    ['cursor', 'Curseur de la souris', ''],
    ['content', 'Contenu ajouté', ''],
    ['visibility', 'Visibilité', ''],
    ['display', 'Affichage (visible ou caché)', ''],
    ['z-index', 'Plan (devant / derrière)', ''],
  ]],
];
const AS_KNOWN_PROPS = AS_PROPS.flatMap(g => g[1].map(p => p[0]));
// Choix cliquables (valeur CSS, libellé) proposés sous le champ de chaque propriété : tout ce qui se règle
// en choisissant parmi plusieurs options doit pouvoir se faire à la souris (demande de l'utilisateur).
const AS_COLOR_CHOICES = [['transparent', 'Transparent'], ['currentColor', 'Comme le texte'], ['#ffffff', 'Blanc'], ['#000000', 'Noir'],
  ['var(--accent)', 'Jaune'], ['var(--plus-blue)', 'Bleu'], ['var(--plus-green)', 'Vert'], ['var(--danger)', 'Rouge']];
const AS_SIZE_CHOICES = [['auto', 'Automatique'], ['100%', 'Toute la place'], ['fit-content', 'Juste le contenu']];
const AS_OVERFLOW_CHOICES = [['visible', 'Dépasse'], ['hidden', 'Coupé'], ['auto', 'Défilement si besoin'], ['scroll', 'Toujours défilement']];
const AS_CHOICES = {
  'color': AS_COLOR_CHOICES, 'background-color': AS_COLOR_CHOICES, 'border-color': AS_COLOR_CHOICES,
  'outline-color': AS_COLOR_CHOICES, 'accent-color': AS_COLOR_CHOICES,
  'stroke': [['none', 'Aucun']].concat(AS_COLOR_CHOICES), 'fill': [['none', 'Aucun']].concat(AS_COLOR_CHOICES),
  'font-style': [['normal', 'Normal'], ['italic', 'Italique']],
  'font-weight': [['400', 'Normal'], ['700', 'Gras']],
  'font-variant': [['normal', 'Normal'], ['small-caps', 'Petites capitales']],
  'text-transform': [['none', 'Normal'], ['uppercase', 'MAJUSCULES'], ['lowercase', 'minuscules'], ['capitalize', 'Première Lettre']],
  'text-decoration': [['none', 'Aucun'], ['underline', 'Souligné'], ['line-through', 'Barré']],
  'text-align': [['left', 'Gauche'], ['center', 'Centré'], ['right', 'Droite'], ['justify', 'Justifié']],
  'white-space': [['normal', 'Retour à la ligne'], ['nowrap', 'Sur une seule ligne'], ['pre-wrap', 'Garder les espaces']],
  'text-overflow': [['clip', 'Couper'], ['ellipsis', 'Points de suspension …']],
  'word-break': [['normal', 'Normal'], ['break-word', 'Couper les mots longs'], ['break-all', 'Couper partout']],
  'text-shadow': [['none', 'Aucune'], ['0 1px 2px rgba(0,0,0,0.6)', 'Légère'], ['0 2px 6px rgba(0,0,0,0.9)', 'Forte'], ['0 0 8px currentColor', 'Lueur']],
  'letter-spacing': [['normal', 'Normal'], ['1px', 'Écarté'], ['3px', 'Très écarté']],
  'line-height': [['normal', 'Normal'], ['1', 'Serré'], ['1.5', 'Aéré'], ['2', 'Très aéré']],
  'background': [['none', 'Aucun'], ['transparent', 'Transparent'], ['linear-gradient(180deg, #1d4ed8, #0a0e16)', 'Dégradé bleu'],
    ['linear-gradient(180deg, #15803d, #0a110d)', 'Dégradé vert'], ['linear-gradient(135deg, #f08a24, #e8c547)', 'Dégradé orange'],
    ['linear-gradient(180deg, rgba(255,255,255,0.08), transparent)', 'Reflet léger']],
  'opacity': [['1', 'Opaque'], ['0.75', '75 %'], ['0.5', 'Moitié'], ['0.25', '25 %'], ['0', 'Invisible']],
  'border': [['none', 'Aucune'], ['1px solid var(--border)', 'Fine (couleur des cadres)'], ['1px solid #ffffff', 'Fine blanche'], ['2px solid currentColor', 'Épaisse (couleur du texte)']],
  'border-width': [['0', 'Aucune'], ['1px', 'Fine'], ['2px', 'Moyenne'], ['4px', 'Épaisse']],
  'border-style': [['none', 'Aucune'], ['solid', 'Pleine'], ['dashed', 'Tirets'], ['dotted', 'Pointillés'], ['double', 'Double']],
  'border-radius': [['0', 'Carré'], ['4px', 'Léger'], ['8px', 'Moyen'], ['14px', 'Fort'], ['999px', 'Pilule'], ['50%', 'Rond']],
  'outline': [['none', 'Aucun'], ['1px solid #ffffff', 'Fin blanc'], ['2px solid #ffffff', 'Blanc'], ['2px solid var(--accent)', 'Jaune'], ['2px dashed #ffffff', 'Tirets']],
  'outline-offset': [['0', 'Collé'], ['2px', 'Décollé'], ['-2px', 'À l\'intérieur']],
  'box-shadow': [['none', 'Aucune'], ['0 2px 8px rgba(0,0,0,0.5)', 'Ombre légère'], ['0 6px 20px rgba(0,0,0,0.7)', 'Ombre forte'],
    ['0 0 12px rgba(56,189,248,0.6)', 'Halo bleu'], ['0 0 12px rgba(232,197,71,0.6)', 'Halo jaune'], ['0 0 12px rgba(80,220,140,0.6)', 'Halo vert'],
    ['inset 0 0 0 1px rgba(255,255,255,0.15)', 'Contour intérieur']],
  'stroke-width': [['1', 'Fin'], ['2', 'Normal'], ['3', 'Épais']],
  'stroke-linecap': [['round', 'Arrondi'], ['butt', 'Droit'], ['square', 'Carré']],
  'stroke-linejoin': [['round', 'Arrondi'], ['miter', 'Pointu'], ['bevel', 'Biseauté']],
  'width': AS_SIZE_CHOICES, 'height': AS_SIZE_CHOICES,
  'min-width': [['0', 'Aucune'], ['auto', 'Automatique']], 'min-height': [['0', 'Aucune'], ['auto', 'Automatique']],
  'max-width': [['none', 'Aucune'], ['100%', 'Toute la place']], 'max-height': [['none', 'Aucune'], ['100%', 'Toute la place']],
  'padding': [['0', 'Aucune'], ['4px', 'Petite'], ['8px', 'Moyenne'], ['16px', 'Grande']],
  'margin': [['0', 'Aucune'], ['auto', 'Centré'], ['4px', 'Petite'], ['8px', 'Moyenne'], ['16px', 'Grande']],
  'gap': [['0', 'Aucun'], ['4px', 'Petit'], ['8px', 'Moyen'], ['16px', 'Grand']],
  'filter': [['none', 'Aucun'], ['brightness(1.2)', 'Plus clair'], ['brightness(0.8)', 'Plus sombre'], ['saturate(1.5)', 'Plus saturé'],
    ['grayscale(1)', 'Noir et blanc'], ['blur(2px)', 'Flou'], ['drop-shadow(0 2px 4px rgba(0,0,0,0.6))', 'Ombre portée']],
  'backdrop-filter': [['none', 'Aucun'], ['blur(6px)', 'Flouter l\'arrière-plan']],
  'transform': [['none', 'Aucune'], ['scale(1.1)', 'Agrandi'], ['scale(0.9)', 'Réduit'], ['rotate(-3deg)', 'Penché'], ['translateY(-2px)', 'Remonté']],
  'transition': [['none', 'Aucune'], ['all 0.15s ease', 'Rapide'], ['all 0.3s ease', 'Douce'], ['all 0.6s ease', 'Lente']],
  'animation': [['none', 'Aucune']],
  'cursor': [['default', 'Flèche'], ['pointer', 'Main'], ['text', 'Texte'], ['move', 'Déplacer'], ['grab', 'Saisir'], ['not-allowed', 'Interdit'], ['crosshair', 'Viseur']],
  'content': [['none', 'Aucun'], ['""', 'Vide']],
  'visibility': [['visible', 'Visible'], ['hidden', 'Caché (garde sa place)']],
  'display': [['none', 'Caché'], ['block', 'Bloc'], ['inline-block', 'En ligne (bloc)'], ['inline', 'En ligne'], ['flex', 'Flex'], ['inline-flex', 'Flex en ligne'], ['grid', 'Grille']],
  'z-index': [['auto', 'Automatique'], ['1', 'Devant'], ['100', 'Très devant'], ['-1', 'Derrière']],
  'position': [['static', 'Normale'], ['relative', 'Relative'], ['absolute', 'Absolue'], ['fixed', 'Fixe à l\'écran'], ['sticky', 'Collante']],
  'flex-direction': [['row', 'En ligne →'], ['row-reverse', 'En ligne ←'], ['column', 'En colonne ↓'], ['column-reverse', 'En colonne ↑']],
  'flex-wrap': [['nowrap', 'Une seule ligne'], ['wrap', 'Passer à la ligne']],
  'justify-content': [['flex-start', 'Au début'], ['center', 'Au centre'], ['flex-end', 'À la fin'], ['space-between', 'Écartés'], ['space-around', 'Espacés'], ['space-evenly', 'Espacés égal']],
  'align-items': [['stretch', 'Étirés'], ['flex-start', 'Début'], ['center', 'Centre'], ['flex-end', 'Fin'], ['baseline', 'Ligne du texte']],
  'align-self': [['auto', 'Automatique'], ['flex-start', 'Début'], ['center', 'Centre'], ['flex-end', 'Fin'], ['stretch', 'Étiré']],
  'overflow': AS_OVERFLOW_CHOICES, 'overflow-x': AS_OVERFLOW_CHOICES, 'overflow-y': AS_OVERFLOW_CHOICES,
  'object-fit': [['cover', 'Remplir (rogner)'], ['contain', 'Tout montrer'], ['fill', 'Étirer']],
  'pointer-events': [['auto', 'Cliquable'], ['none', 'Non cliquable']],
  'user-select': [['auto', 'Normal'], ['none', 'Non sélectionnable'], ['text', 'Sélectionnable']],
  'vertical-align': [['top', 'Haut'], ['middle', 'Milieu'], ['bottom', 'Bas'], ['baseline', 'Ligne du texte']],
  'box-sizing': [['border-box', 'Bordure comprise'], ['content-box', 'Bordure en plus']],
  'background-size': [['cover', 'Couvrir'], ['contain', 'Contenir'], ['auto', 'Automatique']],
  'background-repeat': [['no-repeat', 'Sans répétition'], ['repeat', 'Répéter']],
  'background-position': [['center', 'Centre'], ['top', 'Haut'], ['bottom', 'Bas'], ['left', 'Gauche'], ['right', 'Droite']],
  'mix-blend-mode': [['normal', 'Normal'], ['multiply', 'Produit'], ['screen', 'Éclaircir'], ['overlay', 'Incrustation']],
  'aspect-ratio': [['auto', 'Libre'], ['1', 'Carré'], ['16 / 9', '16/9'], ['4 / 3', '4/3']],
};
// Libellés en français (liste « Ajouter une propriété » et lignes de « Tout le CSS »).
const AS_PROP_LABELS = Object.assign(Object.fromEntries(AS_PROPS.flatMap(g => g[1].map(p => [p[0], p[1]]))), {
  'outline-color': 'Couleur du contour', 'outline-offset': 'Écart du contour', 'accent-color': 'Couleur des cases à cocher',
  'font-variant': 'Variante de police', 'text-overflow': 'Texte trop long', 'word-break': 'Coupure des mots',
  'backdrop-filter': 'Effet sur l\'arrière-plan', 'animation': 'Animation', 'border': 'Bordure complète',
  'stroke-linecap': 'Bouts des traits (icônes)', 'stroke-linejoin': 'Angles des traits (icônes)',
  'position': 'Positionnement', 'top': 'Décalage haut', 'right': 'Décalage droite', 'bottom': 'Décalage bas', 'left': 'Décalage gauche',
  'flex-direction': 'Sens des éléments', 'flex-wrap': 'Passage à la ligne des éléments', 'justify-content': 'Répartition des éléments',
  'align-items': 'Alignement des éléments', 'align-self': 'Alignement de l\'élément', 'flex': 'Part de la place (flex)',
  'overflow': 'Contenu qui dépasse', 'overflow-x': 'Dépassement horizontal', 'overflow-y': 'Dépassement vertical',
  'object-fit': 'Ajustement des images', 'pointer-events': 'Clics', 'user-select': 'Sélection du texte',
  'vertical-align': 'Alignement vertical', 'box-sizing': 'Calcul de la taille', 'aspect-ratio': 'Proportions',
  'background-size': 'Taille de l\'image de fond', 'background-repeat': 'Répétition du fond', 'background-position': 'Position du fond',
  'mix-blend-mode': 'Mélange des couleurs',
});
// Aides (curseur, couleur) des propriétés hors AS_PROPS qu'on peut ajouter à la main.
const AS_EXTRA_KINDS = {
  'outline-color': 'color', 'accent-color': 'color', 'outline-offset': 'range:-10:20:1:px', 'flex': 'range:0:10:1:',
  'top': 'range:-200:600:1:px', 'right': 'range:-200:600:1:px', 'bottom': 'range:-200:600:1:px', 'left': 'range:-200:600:1:px',
};
const _asPropLabel = p => AS_PROP_LABELS[p] || p;
const AS_ADDABLE = [...new Set(Object.keys(AS_PROP_LABELS).concat(Object.keys(AS_CHOICES)))]
  .sort((a, b) => _asPropLabel(a).localeCompare(_asPropLabel(b), 'fr'));
// Type d'aide pour une propriété : celle d'AS_PROPS si elle y est, sinon déduite de la valeur.
function _asKindOfProp(p, v) {
  const known = AS_PROPS.flatMap(g => g[1]).find(x => x[0] === p);
  if (known) return known[2];
  if (AS_EXTRA_KINDS[p]) return AS_EXTRA_KINDS[p];
  return _asKindFor(p, v || '');
}
function _asChoicesFor(p, kind) {
  if (AS_CHOICES[p]) return AS_CHOICES[p];
  if (p === '--transition') return AS_CHOICES.transition;
  if (/^--radius/.test(p)) return AS_CHOICES['border-radius'];
  return kind === 'color' ? AS_COLOR_CHOICES : null;
}
let _asPending = {}; // propriétés ajoutées par la liste, pas encore réglées : { 'e:<id>' | 'r:<id>': [prop] }
const AS_FONTS = ["'Brygada 1918', serif", "Arial, sans-serif", "'Syne', sans-serif", "'Space Mono', monospace",
  "Verdana, sans-serif", "Tahoma, sans-serif", "'Trebuchet MS', sans-serif", "'Segoe UI', sans-serif",
  "system-ui, sans-serif", "Georgia, serif", "'Times New Roman', serif", "'Courier New', monospace",
  "Impact, sans-serif", "'Comic Sans MS', cursive"];
const AS_CATALOG = [
  ['Général', [['Page entière (fond + tout le texte)', 'body'], ['Champs de saisie', 'input, textarea, select'], ['Toutes les icônes', 'svg.lucide']]],
  ['Boutons', [['Tous les boutons', 'button'], ['Tous les boutons (au survol)', 'button:hover'],
    ['Gros bouton Chemin', '.btn-path'], ['Boutons "+ …" verts', '.btn-plus-green'], ['Boutons d\'action (Créer, OK…)', '.btn-action'],
    ['Boutons de la Tier List', '.tl-toolbar-btn'], ['Bouton LesMichels (haut gauche)', '.page-switcher'],
    ['Logo "Les"', '.logo-les'], ['Logo "Michels"', '.logo-michels'], ['Bouton Profil', '.btn-profile-header']]],
  ['Cadres et fenêtres', [['Modals (cadre)', '.modal-box'], ['Fond sombre des modals', '.modal-overlay'],
    ['Titres des modals', '.modal-header h3'], ['Menus contextuels', '.ctx-menu'], ['Lignes des menus', '.ctx-menu-item'],
    ['Lignes des menus (au survol)', '.ctx-menu-item:hover'], ['Drawers / panneaux', '.folders-panel'],
    ['Cadre Dossiers', '.fp-tree-frame'], ['Lignes de dossiers', '.fp-folder-row'], ['Panneau Cases', '.cases-sidebar']]],
  ['Bingo', [['Grilles', '.bingo-grid'], ['Cases', '.bingo-cell'], ['Texte des cases', '.bingo-cell-text'], ['Cadre New/Stats/Idées', '.bingo-tools-frame']]],
  ['Tier List', [['Rangées de tiers', '.tl-tier-row'], ['Étiquettes des tiers', '.tl-tier-label-cell'], ['Images', '.tl-img-card'],
    ['Noms des images', '.tl-img-label'], ['Zone Non placés', '.tl-unplaced-section']]],
];
const AS_VAR_LABELS = {
  '--bg': 'Fond de la page', '--surface': 'Fond des cadres', '--surface-2': 'Fond des cadres (niveau 2)',
  '--surface-3': 'Fond des cadres (niveau 3)', '--border': 'Bordures', '--accent': 'Accent (jaune)',
  '--accent-dim': 'Accent atténué', '--accent-glow': 'Halo accent', '--text': 'Texte', '--text-muted': 'Texte secondaire',
  '--text-faint': 'Texte très discret', '--bingo-glow': 'Halo bingo', '--bingo-line': 'Ligne de bingo',
  '--bingo-green': 'Vert bingo', '--bingo-green-dim': 'Vert bingo atténué', '--danger': 'Danger (rouge)',
  '--success': 'Succès (vert)', '--radius': 'Arrondi', '--radius-lg': 'Arrondi (grand)', '--font-ui': 'Police interface',
  '--font-mono': 'Police mono', '--transition': 'Transition', '--plus-green': 'Boutons "+" verts',
  '--plus-green-soft': 'Survol "+ Tier list"', '--plus-blue': 'Boutons "+ Dossier" bleus', '--plus-gap': 'Écart des boutons "+"',
};
const AS_X_LIMIT = 60;    // règles affichées à la fois dans "Tout le CSS"
const AS_GAL_LIMIT = 150; // icônes affichées à la fois dans la galerie

let _asSetups = {};
let _asAutoBackup = null;
let _asSetupsListening = false;
let _asTab = 'simple';
let _asOpenRuleId = null;     // règle générale dépliée (onglet Éléments)
let _asXOpen = null;          // règle de style.css dépliée (Tout le CSS + "Choisir dans la page")
let _asXQuery = '';
let _asXModOnly = false;
let _asXTimer = null;
let _asPickCandidates = null; // { desc, list, now, other, icon } après "Choisir dans la page"
let _asPicking = false;
let _asArmed = null;          // bouton en attente de confirmation (2e clic)
let _asArmedTimer = null;
let _asPanel = null;
let _asIconNames = null;      // icônes utilisées par l'appli (page + code), chargées à la 1re ouverture de l'onglet
let _asIconTarget = null;     // icône à remplacer par le prochain clic dans la galerie
let _asIconUsedQuery = '';
let _asIconGalQuery = '';

function _asEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Dernier sélecteur composé (après le dernier espace / > / + / ~) : l'élément réellement visé.
function _asLastCompound(p) {
  let depth = 0, cut = 0;
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) cut = i + 1;
  }
  return p.slice(cut);
}
// Sélecteur sans pseudo-élément ni état (survol, focus…), pour trouver les éléments concernés dans la page.
function _asStripPart(p) {
  const i = _asPseudoElIdx(p);
  return (i < 0 ? p : p.slice(0, i)).replace(AS_STATE_RE, '').trim();
}
function _asQuerySel(sel) {
  return _asSplitTop(_asCleanSel(sel)).map(_asStripPart).filter(Boolean).join(',');
}
// Éléments de l'appli correspondant au sélecteur (jamais ceux du panneau), null si sélecteur invalide.
function _asQSA(sel) {
  try { return [...document.querySelectorAll(sel)].filter(e => !e.closest('#as-panel')); } catch (e) { return null; }
}
function _asCount(sel) {
  const l = _asQSA(_asCleanSel(sel));
  return l ? l.length : -1;
}
function _asFirstMatch(sel) {
  const q = _asQuerySel(sel);
  const l = q ? _asQSA(q) : null;
  return l && l.length ? l[0] : null;
}
function _asComputed(sel, prop) {
  const el = _asFirstMatch(sel);
  if (!el) return '';
  return (getComputedStyle(el).getPropertyValue(prop) || '').trim();
}
function _asToHex(val) {
  val = String(val || '').trim();
  let m = /^#([0-9a-f]{6})$/i.exec(val);
  if (m) return '#' + m[1].toLowerCase();
  m = /^#([0-9a-f]{3})$/i.exec(val);
  if (m) return '#' + m[1].split('').map(c => c + c).join('').toLowerCase();
  m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(val);
  if (m) return '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('');
  return '';
}

// Déclarations d'origine d'une règle ("prop: valeur !important;" …), raccourcis (border, padding…) gardés.
function _asParseDecls(text) {
  const out = [];
  let depth = 0, cur = '', q = null;
  const push = s => {
    const i = s.indexOf(':');
    if (i < 0) return;
    let p = s.slice(0, i).trim();
    if (!p.startsWith('--')) p = p.toLowerCase();
    let v = s.slice(i + 1).trim();
    const imp = /!important$/i.test(v);
    v = v.replace(/!important$/i, '').trim();
    if (p) out.push({ p, v, imp });
  };
  for (const ch of text) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { push(cur); cur = ''; continue; }
    cur += ch;
  }
  push(cur);
  return out;
}
// Aide de saisie selon la propriété / la valeur d'origine : couleur, curseur numérique, police ou texte.
function _asKindFor(p, v) {
  if (p === 'font-family') return 'font';
  if (/color$/.test(p) || p === 'fill' || p === 'stroke'
    || (p === 'background' && !/gradient|url\(/i.test(v) && /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|var\(--[\w-]+\)|[a-z]+)$/i.test(v))) return 'color';
  const m = /^(-?\d*\.?\d+)(px|rem|em|%|vh|vw)?$/.exec(v);
  if (!m) return '';
  const n = parseFloat(m[1]), unit = m[2] || '';
  if (p === 'opacity') return 'range:0:1:0.05:';
  if (unit === 'px') return 'range:' + (n < 0 ? -200 : 0) + ':' + Math.max(100, Math.ceil(Math.abs(n) * 4)) + ':1:px';
  if (unit === '%') return 'range:0:100:1:%';
  if (unit === 'vh' || unit === 'vw') return 'range:0:100:1:' + unit;
  return 'range:' + (n < 0 ? -5 : 0) + ':' + Math.max(5, Math.ceil(Math.abs(n) * 4)) + ':' + (unit || n % 1 ? 0.05 : 1) + ':' + unit;
}

function _asIconSvg(s) {
  const inner = _asIconInner(s);
  return inner
    ? '<svg class="as-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>'
    : '<span class="as-ico as-n">?</span>';
}
// Icônes utilisées par l'appli : présentes dans la page + citées dans index.html / app.js.
function _asLoadIconNames() {
  if (_asIconNames) return;
  _asIconNames = [];
  const set = new Set();
  document.querySelectorAll('[data-lucide]').forEach(e => { if (!e.closest('#as-panel')) set.add(e.getAttribute('data-lucide')); });
  const appSrc = (document.querySelector('script[src*="app.js"]') || {}).src || 'app.js';
  Promise.all(['index.html', appSrc].map(u => fetch(u).then(r => r.text()).catch(() => ''))).then(texts => {
    texts.forEach(t => {
      for (const m of t.matchAll(/data-lucide=\\?["']([a-z0-9-]+)/g)) set.add(m[1]);
      for (const m of t.matchAll(/['"]data-lucide['"]\s*,\s*['"]([a-z0-9-]+)['"]/g)) set.add(m[1]);
      for (const m of t.matchAll(/icon\w*['"]?\s*[:=]\s*['"]([a-z0-9-]+)['"]/gi)) set.add(m[1]);
    });
    _asIconNames = [...set].filter(n => _asIconNode(n)).sort();
    if (_asTab === 'icons') _asRender();
  });
}

// ── Firebase ──
// Enregistre l'état actuel (+ point de retour pour « Annuler »).
function _asCommit() {
  _asPrune(_asCur);
  _asApply();
  const json = _asStable(_asCur);
  if (json === _asCommittedJSON) return;
  _asUndo.push(_asCommittedJSON);
  if (_asUndo.length > 100) _asUndo.shift();
  _asCommittedJSON = json;
  _asUpdateUndoBtn();
  _asScheduleSession();
}
function _asDoUndo() {
  if (!_asUndo.length) return;
  const json = _asUndo.pop();
  _asCur = _asNormalize(JSON.parse(json));
  _asCommittedJSON = json;
  _asApply();
  _asRender();
  _asScheduleSession();
}
// Sauvegarde continue de la session (demandé 2026-12-02, en cas de fermeture accidentelle ou d'oubli d'enregistrer) :
// 1 s après chaque modif validée, l'état va dans appStyle/sessions/<id de ce chargement de page> (+ tout de suite à la
// fermeture du panneau ou de la page). Jamais réappliqué au chargement (réglages temporaires) : onglet Setups > Charger.
// Seules les AS_SESSION_KEEP sessions les plus récentes sont gardées.
const AS_SESSION_KEEP = 3;
const _asSessionId = _asNewId('x');
let _asSessions = {};
let _asSessionTimer = null;
let _asSessionWritten = false;
let _asSessionHinted = false;
const _asIsEmptyState = d => _asStable(_asNormalize(d)) === _asStable(_asNormalize(null));
function _asSaveSession() {
  clearTimeout(_asSessionTimer);
  _asSessionTimer = null;
  if (!isAdmin()) return;
  _asSessionWritten = true;
  _asRef().child('sessions/' + _asSessionId).set(sanitizeForFirebase({ savedAt: Date.now(), data: JSON.parse(_asCommittedJSON) }))
    .catch(e => console.warn('appStyle session save error:', e));
}
function _asScheduleSession() { clearTimeout(_asSessionTimer); _asSessionTimer = setTimeout(_asSaveSession, 1000); }
function _asFlushSession() { if (_asSessionTimer) _asSaveSession(); }
window.addEventListener('pagehide', _asFlushSession);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') _asFlushSession(); });
function _asSortedSessions() {
  return Object.keys(_asSessions).filter(id => _asSessions[id] && typeof _asSessions[id] === 'object')
    .sort((a, b) => (_asSessions[b].savedAt || 0) - (_asSessions[a].savedAt || 0));
}
function _asOnSessions(snap) {
  _asSessions = snap.val() || {};
  // Ménage (seulement une fois que cette page a écrit sa session) : garder les plus récentes, dont celle-ci.
  if (_asSessionWritten) _asSortedSessions().filter(id => id !== _asSessionId).slice(AS_SESSION_KEEP - 1)
    .forEach(id => _asRef().child('sessions/' + id).remove());
  // À la 1re ouverture du panneau après un rechargement : signaler qu'une session précédente peut être reprise.
  if (!_asSessionHinted) {
    _asSessionHinted = true;
    const prev = _asSortedSessions().find(id => id !== _asSessionId && !_asIsEmptyState(_asSessions[id].data));
    if (prev && _asIsEmptyState(JSON.parse(_asCommittedJSON))) _asMsg('Tes réglages de la session précédente sont sauvegardés : onglet Setups > Charger.');
  }
  if (_asTab === 'setups') _asRender();
}
function _asSaveAutoBackup() {
  _asRef().child('autoBackup').set(sanitizeForFirebase({ savedAt: Date.now(), data: JSON.parse(_asStable(_asCur)) }))
    .catch(e => console.warn('appStyle backup error:', e));
}
function _asListenSetups(on) {
  if (on === _asSetupsListening) return;
  _asSetupsListening = on;
  const s = _asRef().child('setups'), b = _asRef().child('autoBackup'), x = _asRef().child('sessions');
  if (!on) { s.off(); b.off(); x.off(); return; }
  s.on('value', snap => { _asSetups = snap.val() || {}; if (_asTab === 'setups') _asRender(); });
  b.on('value', snap => { _asAutoBackup = snap.val() || null; if (_asTab === 'setups') _asRender(); });
  x.on('value', _asOnSessions);
}

// ── Outils ──
// Pointillés magenta sur les éléments touchés par un sélecteur (survol d'une ligne du panneau).
let _asFlashSel = null;
function _asFlash(sel) {
  if (sel === _asFlashSel) return;
  _asFlashSel = sel;
  document.querySelectorAll('.as-flash').forEach(e => e.classList.remove('as-flash'));
  const q = sel ? _asQuerySel(sel) : '';
  if (!q) return;
  (_asQSA(q) || []).forEach(e => e.classList.add('as-flash'));
}
function _asNewId(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function _asAddRule(sel, label) {
  _asTab = 'general';
  _asGenOpen.forced = true;
  const existing = sel && Object.keys(_asCur.rules).find(id => _asCur.rules[id].sel === sel);
  if (existing) { _asOpenRuleId = existing; _asRender(); return; }
  const id = _asNewId('r');
  const max = Object.values(_asCur.rules).reduce((m, r) => Math.max(m, r.order), 0);
  _asCur.rules[id] = { sel, label: label || '', order: max + 1, deep: /button|btn/i.test(sel), props: {} };
  _asOpenRuleId = id;
  _asCommit();
  _asRender();
  if (!sel) setTimeout(() => { const i = _asPanel.querySelector('[data-rid="' + id + '"] [data-rf="sel"]'); if (i) i.focus(); }, 0);
}
// 2 clics pour les actions qui écrasent/suppriment : le 1er "arme" le bouton (3 s).
function _asConfirm2(key, btn) {
  if (_asArmed === key) { _asArmed = null; clearTimeout(_asArmedTimer); return true; }
  _asArmed = key;
  btn.textContent = 'Confirmer ?';
  btn.classList.add('as-armed');
  clearTimeout(_asArmedTimer);
  _asArmedTimer = setTimeout(() => { _asArmed = null; _asRender(); }, 3000);
  return false;
}

// ── Choisir un élément dans la page ──
function _asPickBox() {
  let b = document.getElementById('as-pick-box');
  if (!b) { b = document.createElement('div'); b.id = 'as-pick-box'; document.documentElement.appendChild(b); }
  return b;
}
function _asPickTarget(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (!el || el.closest('#as-panel')) return null;
  return el.closest('svg') || el;
}
// Mode simple : un clic sur le texte ou l'icône d'un bouton choisit le bouton (l'icône reste accessible dans le fil).
function _asPickChoice(el) {
  if (!el || _asTab !== 'simple' || el.matches('button')) return el;
  return el.closest('button') || el;
}
function _asPickMove(e) {
  const el = _asPickChoice(_asPickTarget(e)), b = _asPickBox();
  if (!el) { b.style.display = 'none'; return; }
  const r = el.getBoundingClientRect();
  Object.assign(b.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
}
function _asPickBlock(e) {
  if (e.target.closest && e.target.closest('#as-panel')) return;
  e.preventDefault();
  e.stopPropagation();
}
function _asPickClick(e) {
  if (e.target.closest && e.target.closest('#as-panel')) return;
  e.preventDefault();
  e.stopPropagation();
  const el = _asPickTarget(e);
  if (el) { _asSClicked = el; _asInspect(_asPickChoice(el)); }
  _asStopPick();
}
function _asPickKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); _asStopPick(); } }
const _AS_PICK_EVENTS = [['mousemove', _asPickMove], ['click', _asPickClick], ['mousedown', _asPickBlock],
  ['pointerdown', _asPickBlock], ['mouseup', _asPickBlock], ['pointerup', _asPickBlock], ['dblclick', _asPickBlock],
  ['contextmenu', _asPickBlock], ['keydown', _asPickKey]];
function _asStartPick() {
  if (_asPicking) return;
  _asPicking = true;
  _AS_PICK_EVENTS.forEach(([t, f]) => document.addEventListener(t, f, true));
  _asRender();
}
function _asStopPick() {
  if (!_asPicking) return;
  _asPicking = false;
  _AS_PICK_EVENTS.forEach(([t, f]) => document.removeEventListener(t, f, true));
  _asPickBox().style.display = 'none';
  _asRender();
}
// Pour l'élément cliqué : règles de style.css qui le touchent (now, survol/focus compris) et ses autres
// états/variantes (other : règles dont l'élément visé porte une de ses classes, ex. .bingo-cell.checked
// pour une case non cochée), + sélecteurs pour créer une règle générale (list).
function _asCandidates(el) {
  const list = [], seen = new Set();
  const add = (sel, who) => {
    if (!sel || seen.has(sel)) return;
    const l = _asQSA(sel), n = l ? l.length : 0;
    if (!n) return;
    seen.add(sel);
    list.push({ sel, n, who });
  };
  const clsOf = x => [...x.classList].filter(c => !/^(hidden|active|open|selected|as-flash)$/.test(c)).map(c => '.' + CSS.escape(c));
  const descr = x => {
    const t = (x.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return '<' + x.tagName.toLowerCase() + '>' + (t ? ' « ' + t + ' »' : '');
  };
  let anc = el.parentElement;
  while (anc && !anc.id && anc !== document.body) anc = anc.parentElement;
  let x = el, depth = 0;
  while (x && x !== document.documentElement && depth < 4) {
    const who = depth === 0 ? 'Élément cliqué ' + descr(x) : 'Parent ' + depth + ' ' + descr(x);
    const tag = x.tagName.toLowerCase(), cls = clsOf(x);
    if (x.id) add('#' + CSS.escape(x.id), who);
    if (cls.length > 1) add(cls.join(''), who);
    cls.forEach(c => add(c, who));
    if (depth === 0 && anc && anc.id) add('#' + CSS.escape(anc.id) + ' ' + (cls[0] || tag), who + ' — seulement dans #' + anc.id);
    if (depth === 0) add(tag, who + ' — tous les <' + tag + '>');
    x = x.parentElement;
    depth++;
  }
  const tokens = [...el.classList].filter(c => c !== 'as-flash').map(c => '\\.' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (el.id) tokens.push('#' + el.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const tokRe = tokens.length ? new RegExp('(' + tokens.join('|') + ')(?![\\w-])') : null;
  const now = [], other = [];
  _asIndexRules().forEach(en => {
    let match = false, related = false;
    for (const p of _asSplitTop(en.sel)) {
      const base = _asStripPart(p);
      if (base) { try { if (el.matches(base)) { match = true; break; } } catch (e) {} }
      if (tokRe && tokRe.test(_asLastCompound(p))) related = true;
    }
    if (match) now.push(en); else if (related) other.push(en);
  });
  const icon = el.matches('svg.lucide') ? _asIconNameOf(el) : '';
  return { desc: descr(el), list, now, other, icon };
}

// ── Noms en français : à quoi sert chaque élément / chaque règle ──
// Nom d'un élément = d'après sa classe principale (AS_CLASS_NAMES, sinon traduction mot à mot avec AS_TOKENS),
// son id (AS_ID_NAMES) ou sa balise (AS_TAG_NAMES). États (cochée, survol…) : AS_STATE_NAMES / AS_PSEUDO_NAMES.
// Modes de la page (classes posées sur body) : AS_MODE_NAMES. Nouvel élément d'UI important → l'ajouter ici.
const AS_CLASS_NAMES = {
  'page-switcher': 'Bouton LesMichels (haut gauche)', 'page-switcher-icon': 'Logo (image)', 'page-switcher-sub': 'Nom de la page (sous LesMichels)',
  'logo': 'Logo LesMichels', 'logo-les': 'Mot « Les » du logo', 'logo-michels': 'Mot « Michels » du logo',
  'page-profile-btn': 'Bouton Profil (haut droite)', 'btn-profile-header': 'Bouton Profil', 'main': 'Zone principale', 'page': 'Page',
  'bingo-cell': 'Case de Bingo', 'bingo-cell-text': 'Texte d\'une case de Bingo', 'bingo-cell-word': 'Mot d\'une case de Bingo',
  'bingo-cell-new-badge': 'Pastille « New » d\'une case', 'bingo-grid': 'Grille de Bingo', 'bingo-hero': 'Haut de la page Bingo',
  'bingo-hero-path': 'Rangée du bouton Chemin (Bingo)', 'bingo-layout': 'Mise en page Bingo', 'bingo-left-col': 'Colonne de gauche (Bingo)',
  'bingo-tools-frame': 'Cadre New / Stats / Idées', 'bingo-creation-group': 'Panneau Création', 'bingo-stats-list': 'Liste des statistiques',
  'bingo-message-inline': 'Message Bingo', 'grid-wrapper': 'Zone des grilles', 'grid-wrapper-secondary-col': 'Colonne des autres grilles',
  'grid-view-wrapper': 'Cadre d\'une grille', 'grid-view-wrapper-main': 'Cadre de la grille favorite', 'grid-view-title-row': 'Titre d\'une grille',
  'grid-view-title-input': 'Champ de renommage d\'une grille', 'grid-title-main-btn': 'Étoile favorite d\'une grille',
  'grid-tab': 'Ligne de grille (fenêtre Grilles)', 'grid-tab-name': 'Nom de grille (fenêtre Grilles)', 'grid-tab-main-btn': 'Étoile (fenêtre Grilles)',
  'grid-tab-del-btn': 'Croix rouge de suppression (fenêtre Grilles)', 'grids-modal-list': 'Liste des grilles (fenêtre Grilles)',
  'grid-name-presets': 'Choix des noms (nouvelle grille)', 'grid-name-preset-check': 'Case à cocher d\'un nom (nouvelle grille)', 'no-grid-msg': 'Message « aucune grille »',
  'btn-path': 'Gros bouton Chemin', 'btn-action': 'Bouton d\'action (OK, Créer…)', 'btn-secondary': 'Bouton secondaire',
  'btn-danger-action': 'Bouton rouge (supprimer…)', 'btn-neutral-action': 'Bouton neutre', 'btn-plus-green': 'Bouton « + … » vert',
  'btn-new-grid': 'Bouton « + Grille »', 'btn-new-bingo-folder': 'Bouton « + Bingo »', 'btn-new-folder-in-grids': 'Bouton « + Dossier »',
  'btn-empty-state': 'Gros bouton « + … »', 'btn-empty-state-blue': 'Gros bouton « + Dossier » bleu', 'btn-icon': 'Petit bouton à icône',
  'btn-icon-square': 'Petit bouton carré à icône', 'btn-google': 'Bouton « Se connecter avec Google »', 'btn-reset': 'Bouton Reset',
  'home-ce-btn': 'Gros bouton « soirée en cours »', 'cases-sidebar': 'Panneau Cases (à droite)', 'cases-toolbar': 'Barre de saisie du panneau Cases',
  'cases-bulk-btn': 'Bouton Activer / Archiver / Supprimer (Cases)', 'cases-bulk-activate': 'Bouton Activer (Cases)',
  'cases-bulk-archive': 'Bouton Archiver (Cases)', 'cases-bulk-delete': 'Bouton Supprimer (Cases)', 'cases-sel-check': 'Case à cocher d\'une case (Cases)',
  'cases-select-all': 'Case « Tout » (Cases)', 'cases-panel-folder-name': 'Nom du bingo (panneau Cases)', 'element-item': 'Ligne d\'une case (panneau Cases)',
  'element-text': 'Texte d\'une case (panneau Cases)', 'element-count': 'Compteur de cases', 'elements-list': 'Liste des cases',
  'elements-tabs': 'Onglets Actives / Archivées / Idées', 'tab-btn': 'Onglet', 'element-presets-box': 'Fenêtre Preset cases',
  'element-presets-row': 'Ligne de preset', 'element-preset-row': 'Ligne de preset', 'element-presets-pane': 'Volet d\'édition des presets',
  'element-preset-fav-btn': 'Étoile favori d\'un preset', 'modal-overlay': 'Fond sombre derrière les fenêtres', 'modal-box': 'Fenêtre',
  'modal-header': 'En-tête de fenêtre', 'modal-body': 'Contenu de fenêtre', 'modal-actions': 'Boutons du bas d\'une fenêtre',
  'modal-text-input': 'Champ de texte (fenêtres)', 'modal-box-sm': 'Petite fenêtre', 'modal-box-md': 'Fenêtre moyenne', 'modal-box-stats': 'Fenêtre Statistiques',
  'modal-folder-select': 'Choix d\'emplacement (fenêtres)', 'modal-item-row': 'Ligne de liste (fenêtres)', 'ctx-menu': 'Menu (clic droit ou déroulant)',
  'ctx-menu-item': 'Ligne de menu', 'ctx-danger': 'Ligne de menu rouge (supprimer…)', 'ctx-green': 'Ligne de menu verte', 'path-menu': 'Menu Chemin',
  'path-menu-sort': 'Tri du menu Chemin', 'path-menu-recent-list': '« À venir » du menu Chemin', 'menu-breadcrumb': 'Fil « Racine \\ … » des menus',
  'folder-tree-dropdown-btn': 'Bouton Emplacement', 'folder-tree-dropdown-panel': 'Menu Emplacement', 'folder-tree-dropdown-choose': 'Bouton « Choisir ce dossier »',
  'folders-page': 'Page Dossiers', 'folders-page-hero': 'Haut de la page Dossiers', 'folders-page-columns': 'Colonnes Bingo / Tier List (page Dossiers)',
  'folders-page-panel': 'Colonne de la page Dossiers', 'folders-panel': 'Drawer (Archives, Corbeille, Cases…)', 'folders-panel-header': 'En-tête de drawer',
  'folders-panel-title': 'Titre de drawer', 'fp-tree-frame': 'Cadre Dossiers', 'fp-tree-frame-header': 'En-tête du cadre Dossiers',
  'fp-tree-frame-title': 'Titre du cadre Dossiers', 'fp-tree-frame-btn-new': 'Petit bouton « + … » du cadre Dossiers', 'fp-folder-row': 'Ligne de dossier / bingo',
  'fp-folder-name': 'Nom d\'un dossier / bingo', 'fp-folder-icon': 'Icône d\'un dossier', 'fp-folder-arrow': 'Flèche d\'un dossier', 'fp-folder-ctx-btn': 'Bouton ⋮ d\'un dossier',
  'fp-recent': 'Cadre « à venir »', 'fp-recent-row': 'Ligne « à venir »', 'fp-recent-title': 'Titre « à venir »', 'fp-recent-path': 'Chemin d\'une ligne « à venir »',
  'fp-icons-breadcrumb': 'Fil « Racine \\ … »', 'fp-icons-crumb': 'Élément du fil « Racine \\ … »', 'fp-icons-crumb-sep': 'Séparateur « \\ »',
  'fp-tpl-list-btn': 'Bouton d\'une liste de template', 'fp-tpl-list-add': 'Petit « + Tier list »', 'fp-empty': 'Message « vide »',
  'tree-node-row': 'Ligne d\'arborescence', 'tree-node-label': 'Nom dans l\'arborescence', 'tree-leaf-row': 'Élément d\'arborescence', 'trash-panel': 'Corbeille',
  'archived-theme-btn': 'Bouton Restaurer / Supprimer (corbeille)', 'prefs-section': 'Section des Préférences', 'prefs-section-title': 'Titre de section (Préférences)',
  'prefs-chip': 'Choix de grille favorite (Préférences)', 'color-picker': 'Sélecteur de couleur', 'color-picker-toggle': 'Bouton « Autre » (couleur)',
  'size-btn': 'Bouton de taille', 'sort-btn': 'Bouton de tri', 'auth-email-form': 'Formulaire de connexion',
  'tl-tier-row': 'Rangée de tier', 'tl-tier-label-cell': 'Étiquette de tier (case colorée)', 'tl-tier-label-text': 'Nom du tier', 'tl-tier-images': 'Zone des images d\'un tier',
  'tl-tier-settings-btn': 'Bouton réglages d\'un tier', 'tl-tier-controls': 'Boutons d\'un tier', 'tl-tiers-zone': 'Cadre des tiers', 'tl-tier-wrap': 'Bloc d\'un tier',
  'tl-img-card': 'Carte d\'image', 'tl-img-label': 'Nom sous une image', 'tl-img-card--text': 'Carte texte', 'tl-img-zoom-btn': 'Loupe d\'une image',
  'tl-unplaced-section': 'Zone Non placés', 'tl-unplaced-header': 'En-tête Non placés', 'tl-unplaced-body': 'Liste des non placés', 'tl-unplaced-label': 'Titre « Non placés »',
  'tl-unplaced-count': 'Compteur (m/n) des non placés', 'tl-unplaced-sort-btn': 'Bouton de tri des non placés', 'tl-toolbar-btn': 'Bouton de la barre Tier List',
  'tl-btn-yellow': 'Bouton jaune (Mode…)', 'tl-btn-orange': 'Bouton orange', 'tl-btn-neutral': 'Bouton neutre (Tier List)', 'tl-btn-reset': 'Bouton Reset (Tier List)',
  'tl-btn-add-image': 'Bouton « + Image »', 'tl-btn-new': 'Bouton « + Template »', 'tl-btn-new-folder': 'Bouton « + Dossier » (Tier List)',
  'tl-control-panel': 'Rangée de contrôle (Tier List)', 'tl-list-options-frame': 'Cadre Taille / Noms / Reset', 'tl-tier-search-input': 'Champ « Rechercher… » (Tier List)',
  'tl-slider': 'Curseur (Tier List)', 'tl-split-handle': 'Barre de séparation Tiers / Non placés', 'tl-split-grip': 'Poignée de la barre de séparation',
  'tl-compare-view': 'Vue Comparaison', 'tl-compare-column': 'Colonne de comparaison', 'tl-compare-column-title': 'Titre de colonne (Comparaison)',
  'tl-slideshow': 'Diaporama', 'tl-slideshow-stage': 'Scène du diaporama', 'tl-slideshow-img': 'Image du diaporama', 'tl-slideshow-name': 'Nom sous l\'image (diaporama)',
  'tl-slideshow-arrow': 'Flèche du diaporama', 'tl-slideshow-tier-btn': 'Bouton d\'envoi dans un tier (diaporama)', 'tl-slideshow-tier-btns': 'Colonne des boutons d\'envoi',
  'tl-empty-state': 'Écran vide (Tier List)', 'tl-empty-btn': 'Gros bouton (écran vide Tier List)', 'tl-preset-dropdown': 'Choix de preset de tiers',
  'tl-swatch': 'Pastille de couleur', 'tl-path-menu-row': 'Ligne du menu Chemin (Tier List)', 'tl-dropdown-item': 'Ligne de menu (Tier List)',
  'tl-drop-placeholder': 'Emplacement de dépôt (glisser)', 'lucide': 'Icône',
  'modal-close': 'Croix de fermeture de fenêtre', 'color-picker-field': 'Sélecteur de couleur', 'btn-generate-global': 'Bouton Générer',
  'btn-generate-fill-empty': 'Bouton « Cases vides » (génération)', 'tl-slideshow-tier-btn--current': 'Bouton d\'envoi dans un tier (diaporama)',
  'tl-slideshow-item--highlight': 'Élément affiché du diaporama', 'tl-slideshow-item--selected': 'Élément affiché du diaporama',
  'tl-img-card--highlight': 'Carte d\'image',
};
const AS_STATE_NAMES = {
  'checked': 'cochée', 'bingo-line': 'dans une ligne gagnante', 'last-checked': 'dernière case validée', 'empty': 'vide', 'active': 'actif / sélectionné',
  'open': 'ouvert', 'selected': 'sélectionné', 'current': 'actuel', 'disabled': 'désactivé', 'archived': 'archivé', 'is-archived': 'archivé', 'hidden': 'caché',
  'collapsed': 'replié', 'dragging': 'pendant un glisser-déposer', 'drag-over': 'quand on glisse quelque chose dessus', 'drag-source-hidden': 'masqué pendant un glisser',
  'highlight': 'en surbrillance', 'elem-checked': 'cochée', 'pane-open': 'volet ouvert', 'has-case-check': 'avec cases à cocher',
  'grid-wrapper-has-main': 'avec grille favorite', 'btn-creation-needed': 'grilles à générer', 'btn-generate-needed': 'génération à faire',
  'btn-generate-done': 'génération faite', 'btn-disabled': 'désactivé', 'tl-compare-highlight': 'en surbrillance', 'tl-search-hidden': 'masqué par la recherche',
  'tl-mode-unavailable': 'mode indisponible', 'tl-slideshow-tier-btn--current': 'zone actuelle', 'tl-img-card--highlight': 'encadrée (à placer)',
  'tl-slideshow-item--selected': 'sélectionné', 'tl-slideshow-item--highlight': 'encadré', 'ctx-active': 'actif', 'tree-hidden': 'caché',
};
const AS_GENERIC_STATES = new Set(['checked', 'empty', 'active', 'open', 'selected', 'current', 'disabled', 'archived', 'is-archived',
  'hidden', 'collapsed', 'dragging', 'drag-over', 'highlight', 'ctx-active', 'btn-disabled']);
// Attributs qui décrivent un état (ex. bouton enfoncé, menu ouvert).
const AS_ATTR_STATES = { 'aria-pressed="true"': 'enfoncé', 'aria-expanded="true"': 'ouvert', 'disabled': 'désactivé', 'aria-selected="true"': 'sélectionné' };
const AS_PSEUDO_NAMES = {
  'hover': 'au survol de la souris', 'focus': 'quand on écrit dedans', 'focus-visible': 'sélectionné au clavier', 'focus-within': 'quand un champ dedans est actif',
  'active': 'pendant le clic', 'disabled': 'désactivé', 'checked': 'coché', 'placeholder': 'texte indicatif gris', 'placeholder-shown': 'vide (texte indicatif affiché)',
  'first-child': 'le premier', 'last-child': 'le dernier', 'nth-child': 'certains seulement', 'empty': 'vide', 'only-child': 'seul', 'before': 'décoration avant',
  'after': 'décoration après', 'selection': 'texte sélectionné', 'visited': 'déjà visité', '-webkit-scrollbar': 'barre de défilement',
  '-webkit-scrollbar-thumb': 'curseur de barre de défilement', '-webkit-scrollbar-track': 'fond de barre de défilement', '-webkit-slider-thumb': 'bouton du curseur',
  '-moz-range-thumb': 'bouton du curseur',
};
const AS_MODE_NAMES = {
  'compare-tierlist-mode': 'en mode Comparaison', 'tl-slideshow-mode': 'en mode Diaporama', 'tl-single-row': 'avec « Rangée unique »',
  'app-loading': 'pendant le chargement', 'tl-split-dragging': 'pendant le réglage de la séparation', 'solo-grid-mode': 'avec une seule grille', 'folder-mode': 'sur un dossier',
};
const AS_ID_NAMES = {
  'page-bingo': 'Page Bingo', 'page-tierlist': 'Page Tier List', 'cases-panel': 'Panneau Cases', 'suggestions-panel': 'Panneau Idées', 'profile-menu': 'Menu Profil',
  'modal-dialog': 'Petite fenêtre de message', 'modal-grids': 'Fenêtre Grilles', 'modal-element-presets': 'Fenêtre Preset cases', 'btn-generate': 'Bouton Générer',
  'btn-bingo-creation': 'Bouton Création', 'bingo-left-col': 'Colonne de gauche (Bingo)', 'tl-hero': 'Haut de la page Tier List', 'tl-control-panel': 'Rangée de contrôle (Tier List)',
  'tl-btn-mode': 'Bouton Mode (Tier List)', 'tl-btn-add-tier': 'Bouton « + Tier »', 'tl-modal-img-zoom': 'Zoom d\'une image', 'tl-tier-search': 'Champ « Rechercher… » (Tier List)',
  'tl-split-handle': 'Barre de séparation Tiers / Non placés', 'btn-add-element': 'Bouton « + » (ajout de case)', 'bingo-secondary-cell-preview': 'Aperçu agrandi d\'une case',
  'global-size-control': 'Réglage Taille', 'tl-list-options-frame': 'Cadre Taille / Noms / Reset', 'modal-prefs': 'Fenêtre Préférences', 'modal-auth': 'Fenêtre de connexion',
};
const AS_TAG_NAMES = {
  '*': 'Tous les éléments', 'html': 'Page entière', 'body': 'Page entière', 'button': 'Bouton', 'input': 'Champ de saisie', 'textarea': 'Zone de texte',
  'select': 'Liste déroulante', 'a': 'Lien', 'img': 'Image', 'svg': 'Icône', 'path': 'Tracé d\'icône', 'span': 'Texte', 'div': 'Bloc', 'label': 'Libellé',
  'h1': 'Titre', 'h2': 'Titre', 'h3': 'Titre', 'h4': 'Titre', 'p': 'Paragraphe', 'ul': 'Liste', 'li': 'Élément de liste', 'i': 'Icône', 'code': 'Code', 'option': 'Option de liste',
};
const AS_TOKENS = {
  btn: 'bouton', cell: 'case', grid: 'grille', grids: 'grilles', row: 'ligne', col: 'colonne', folder: 'dossier', folders: 'dossiers', element: 'case', elements: 'cases',
  modal: 'fenêtre', menu: 'menu', item: 'ligne', tier: 'tier', tiers: 'tiers', slideshow: 'diaporama', panel: 'panneau', main: 'principal', tree: 'arborescence',
  path: 'chemin', new: 'nouveau', list: 'liste', header: 'en-tête', empty: 'vide', unplaced: 'non placés', body: 'contenu', label: 'étiquette', input: 'champ',
  compare: 'comparaison', title: 'titre', ctx: 'contextuel', editor: 'éditeur', dropdown: 'menu déroulant', view: 'vue', name: 'nom', tab: 'onglet', icon: 'icône',
  sidebar: 'panneau latéral', color: 'couleur', img: 'image', generate: 'générer', frame: 'cadre', toolbar: 'barre d\'outils', text: 'texte', sort: 'tri',
  creation: 'création', bulk: 'actions groupées', toggle: 'bascule', recent: 'à venir', picker: 'sélecteur', add: 'ajout', split: 'séparation', secondary: 'secondaire',
  card: 'carte', hero: 'haut de page', images: 'images', check: 'case à cocher', box: 'boîte', trash: 'corbeille', handle: 'poignée', arrow: 'flèche', group: 'groupe',
  drag: 'glisser', confirm: 'confirmation', size: 'taille', del: 'supprimer', tools: 'outils', select: 'choix', profile: 'profil', prefs: 'préférences', pane: 'volet',
  wrap: 'bloc', move: 'déplacer', head: 'en-tête', form: 'formulaire', control: 'contrôle', chip: 'puce', actions: 'actions', tabs: 'onglets', search: 'recherche',
  stats: 'statistiques', settings: 'réglages', separator: 'séparateur', image: 'image', grip: 'poignée', field: 'champ', edit: 'édition', breadcrumb: 'fil',
  count: 'compteur', slider: 'curseur', swatch: 'pastille', dot: 'pastille', nav: 'navigation', badge: 'pastille', close: 'fermer', children: 'contenu', column: 'colonne',
  fav: 'favori', crumb: 'élément du fil', layout: 'mise en page', lists: 'listes', tpl: 'template', ce: 'soirée en cours', numbering: 'numérotation',
  dropzone: 'zone de dépôt', placeholder: 'emplacement', stage: 'scène', hint: 'aide', msg: 'message', message: 'message', top: 'haut', left: 'gauche', right: 'droite',
};
function _asClassLabel(c) {
  if (AS_CLASS_NAMES[c]) return AS_CLASS_NAMES[c];
  const t = c.split(/-+/).filter(Boolean);
  let ctx = '', kind = '';
  if (t[0] === 'tl') { ctx = ' (Tier List)'; t.shift(); } else if (t[0] === 'fp') { ctx = ' (page Dossiers)'; t.shift(); }
  if (t[0] === 'btn') { kind = 'Bouton '; t.shift(); }
  const w = t.map(x => AS_TOKENS[x] || x);
  if (!w.length) return c;
  const txt = kind ? kind + w.join(' ') : w[w.length - 1] + (w.length > 1 ? ' de ' + w.slice(0, -1).reverse().join(' de ') : '');
  return txt.charAt(0).toUpperCase() + txt.slice(1) + ctx;
}
// Sélecteur composé (sans espace ni > + ~) découpé : balise, ids, classes, pseudo-classes, pseudo-éléments, contenus de :not().
function _asParseCompound(c) {
  const r = { tag: '', ids: [], cls: [], ps: [], pe: [], not: [], attrs: [] };
  let i = 0;
  const m = /^([a-zA-Z][\w-]*|\*)/.exec(c);
  if (m) { r.tag = m[1].toLowerCase(); i = m[1].length; }
  while (i < c.length) {
    const ch = c[i];
    if (ch === '.' || ch === '#') {
      const mm = /^(?:\\.|[\w-])+/.exec(c.slice(i + 1));
      const v = mm ? mm[0].replace(/\\/g, '') : '';
      (ch === '.' ? r.cls : r.ids).push(v);
      i += 1 + (mm ? mm[0].length : 0);
      continue;
    }
    if (ch === '[') { const e = c.indexOf(']', i); r.attrs.push(c.slice(i + 1, e < 0 ? c.length : e).replace(/'/g, '"')); i = e < 0 ? c.length : e + 1; continue; }
    if (ch === ':') {
      const dbl = c[i + 1] === ':', st = i + (dbl ? 2 : 1);
      const mm = /^[\w-]+/.exec(c.slice(st));
      const name = mm ? mm[0] : '';
      let j = st + name.length, args = '';
      if (c[j] === '(') {
        let d = 0, k = j;
        for (; k < c.length; k++) { if (c[k] === '(') d++; else if (c[k] === ')') { d--; if (!d) break; } }
        args = c.slice(j + 1, k);
        j = k + 1;
      }
      if (dbl || /^(before|after|first-line|first-letter)$/.test(name)) r.pe.push(name);
      else if (name === 'not') r.not.push(args);
      else if (name !== 'is' && name !== 'where') r.ps.push(name);
      i = j;
      continue;
    }
    i++;
  }
  return r;
}
function _asCompounds(p) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of p) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) { if (cur) out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
function _asMainClass(d) {
  const cls = d.cls.filter(c => !AS_STATE_NAMES[c] && !AS_MODE_NAMES[c]);
  const named = cls.filter(c => AS_CLASS_NAMES[c]);
  return named.length ? named[named.length - 1] : (cls[0] || '');
}
function _asCompoundName(d) {
  const mc = _asMainClass(d);
  if (mc) return _asClassLabel(mc);
  const icon = d.attrs.find(a => /^data-lucide/.test(a));
  if (icon) { const m = /="?([\w-]+)/.exec(icon); return m ? 'Icône « ' + m[1] + ' »' : 'Icône'; }
  const comp = d.cls.find(c => !AS_GENERIC_STATES.has(c) && AS_CLASS_NAMES[c]);
  if (comp) return AS_CLASS_NAMES[comp];
  if (d.ids.length) return AS_ID_NAMES[d.ids[0]] || ('Élément « ' + d.ids[0] + ' »');
  if (d.tag) return AS_TAG_NAMES[d.tag] || d.tag;
  if (d.ps.includes('root')) return 'Page entière';
  return d.cls.length ? 'Élément' : 'Tous les éléments';
}
function _asCompoundStates(d) {
  const mc = _asMainClass(d), out = [];
  d.cls.forEach(c => {
    if (c === mc) return;
    if (AS_STATE_NAMES[c]) out.push(AS_STATE_NAMES[c]);
    else if (AS_MODE_NAMES[c]) out.push(AS_MODE_NAMES[c]);
  });
  d.attrs.forEach(a => { if (AS_ATTR_STATES[a]) out.push(AS_ATTR_STATES[a]); });
  d.ps.filter(x => x !== 'root').forEach(x => out.push(AS_PSEUDO_NAMES[x] || x));
  d.not.forEach(a => {
    const names = _asSplitTop(a).map(x => {
      const nd = _asParseCompound(x), st = _asCompoundStates(nd);
      return (nd.cls.some(c => AS_STATE_NAMES[c]) || nd.ps.length) && st.length ? st.join(', ') : _asCompoundName(nd);
    });
    out.push('sauf ' + names.join(' / '));
  });
  d.pe.forEach(x => out.push(AS_PSEUDO_NAMES[x] || x));
  return out;
}
function _asDescribePart(p, media) {
  const comps = _asCompounds(p);
  const last = _asParseCompound(comps.pop() || '*');
  const ctx = [];
  comps.forEach(c => {
    const d = _asParseCompound(c);
    const modes = d.cls.filter(x => AS_MODE_NAMES[x]).map(x => AS_MODE_NAMES[x]);
    if (modes.length) { ctx.push(...modes); return; }
    if ((d.tag === 'body' || d.tag === 'html' || d.ps.includes('root')) && !d.cls.length && !d.ids.length) return;
    const st = _asCompoundStates(d);
    ctx.push('dans « ' + _asCompoundName(d) + ' »' + (st.length ? ' (' + st.join(', ') + ')' : ''));
  });
  if (media) ctx.push(/max-width/i.test(media) ? 'sur petit écran' : /min-width/i.test(media) ? 'sur grand écran' : 'selon l\'écran');
  return { name: _asCompoundName(last), states: _asCompoundStates(last), ctx };
}
// Titre en français d'une règle de style.css, ex. « Case de Bingo — cochée » ou « Bouton — au survol de la souris · dans « Fenêtre » ».
function _asRuleTitle(en) {
  if (en._title) return en._title;
  const fmt = d => d.name + (d.states.length ? ' — ' + d.states.join(', ') : '') + (d.ctx.length ? ' · ' + d.ctx.join(' · ') : '');
  let ds = _asSplitTop(en.sel).map(p => _asDescribePart(p, en.media));
  const deco = d => d.states.length && d.states.every(x => /^décoration/.test(x));
  if (ds.some(d => !deco(d))) ds = ds.filter(d => !deco(d) || !ds.some(o => o !== d && !deco(o) && o.name === d.name));
  const uniq = [...new Set(ds.map(fmt))];
  en._title = uniq.slice(0, 2).join(' / ') + (uniq.length > 2 ? ' (+ ' + (uniq.length - 2) + ' autres)' : '');
  return en._title;
}
function _asElName(el) {
  const d = { tag: el.tagName.toLowerCase(), ids: el.id ? [el.id] : [], cls: [...el.classList].filter(c => !/^as-/.test(c)), ps: [], pe: [], not: [], attrs: [] };
  let n = _asCompoundName(d);
  if (el.id && AS_ID_NAMES[el.id]) n = AS_ID_NAMES[el.id];
  if (el.matches('svg.lucide')) n = 'Icône « ' + _asIconNameOf(el) + ' »';
  const st = d.cls.filter(c => AS_STATE_NAMES[c]).map(c => AS_STATE_NAMES[c]);
  return n + (st.length ? ' (' + st.join(', ') + ')' : '');
}
function _asElText(el) {
  const t = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  return t ? '« ' + t.slice(0, 50) + (t.length > 50 ? '…' : '') + ' »' : '';
}

// ── Explications tirées des commentaires de style.css ──
// style.css est relu tel quel (texte) : chaque règle reçoit sa partie (commentaire ═══ = section, ── = sous-partie)
// et le commentaire placé juste au-dessus d'elle. Clé = media + sélecteur normalisé + n-ième occurrence, comme
// l'index CSSOM (_asIndexRules), le navigateur réécrivant un peu les sélecteurs (espaces, guillemets, ::before).
let _asSrcMap = null;
function _asNormSel(s) {
  return String(s).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([>+~,])\s*/g, '$1').replace(/'/g, '"')
    .replace(/(^|[^:]):(before|after|first-line|first-letter)(?![\w-])/g, '$1::$2').replace(/\*(?=[:.#[])/g, '').trim();
}
function _asNormMedia(m) {
  return String(m || '').replace(/\s+/g, ' ').replace(/\s*:\s*/g, ':').replace(/\(\s*/g, '(').replace(/\s*\)/g, ')').trim().toLowerCase();
}
function _asCleanComment(body) {
  return body.replace(/[═─]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function _asShortTitle(t) {
  const s = t.split(/ : | \(|\. /)[0].trim();
  return s.length > 70 ? s.slice(0, 67) + '…' : s;
}
function _asParseSource(txt) {
  const out = new Map(), counts = {}, stack = [];
  let i = 0, section = '', sub = '', subLong = '', comment = '';
  const n = txt.length;
  const skipBlock = () => {
    let d = 0;
    while (i < n) {
      const c = txt[i];
      if (c === '/' && txt[i + 1] === '*') { const e = txt.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { i++; while (i < n && txt[i] !== c) { if (txt[i] === '\\') i++; i++; } i++; continue; }
      if (c === '{') d++;
      else if (c === '}') { d--; if (d === 0) { i++; return; } }
      i++;
    }
  };
  while (i < n) {
    const c = txt[i];
    if (/\s/.test(c) || c === '﻿') { i++; continue; }
    if (c === '/' && txt[i + 1] === '*') {
      const e = txt.indexOf('*/', i + 2), body = txt.slice(i + 2, e < 0 ? n : e);
      i = e < 0 ? n : e + 2;
      const clean = _asCleanComment(body);
      // (le grand titre du tout début de fichier n'est pas une partie de l'appli : ignoré)
      if (/═{3,}/.test(body)) { section = out.size ? _asShortTitle(clean) : ''; sub = ''; subLong = ''; comment = ''; }
      else if (/──/.test(body)) { sub = _asShortTitle(clean); subLong = clean; comment = ''; }
      else comment = clean;
      continue;
    }
    if (c === '}') { stack.pop(); i++; continue; }
    let j = i, q = null, depth = 0;
    while (j < n) {
      const ch = txt[j];
      if (q) { if (ch === q) q = null; j++; continue; }
      if (ch === '"' || ch === "'") { q = ch; j++; continue; }
      if (ch === '/' && txt[j + 1] === '*') { const e = txt.indexOf('*/', j + 2); j = e < 0 ? n : e + 2; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && (ch === '{' || ch === ';')) break;
      j++;
    }
    const prelude = txt.slice(i, j).trim();
    if (txt[j] === ';') { i = j + 1; continue; }
    if (/^@(media|supports)/i.test(prelude)) { stack.push(_asNormMedia(prelude.replace(/^@(media|supports)\s*/i, ''))); i = j + 1; continue; }
    if (prelude.startsWith('@')) { i = j; skipBlock(); continue; }
    const k = stack.join(' and ') + '|' + _asNormSel(prelude);
    const cnt = counts[k] = (counts[k] || 0) + 1;
    out.set(k + '|' + cnt, { section, sub, subLong, comment });
    comment = '';
    i = j;
    skipBlock();
  }
  return out;
}
let _asSrcLoading = false;
function _asLoadSource() {
  if (_asSrcMap || _asSrcLoading) return;
  const sh = [...document.styleSheets].find(s => s.href && /\/style\.css(\?|$)/.test(s.href));
  if (!sh) return;
  _asSrcLoading = true;
  fetch(sh.href).then(r => r.text()).then(txt => {
    _asSrcMap = _asParseSource(txt);
    if (_asPanelOpen()) _asRender();
  }).catch(() => { _asSrcMap = new Map(); });
}
function _asSrcInfo(en) {
  _asLoadSource();
  if (!_asSrcMap || !en) return null;
  return _asSrcMap.get(_asNormMedia(en.media) + '|' + _asNormSel(en.sel) + '|' + en.n) || null;
}
function _asSecOf(en) {
  const s = _asSrcInfo(en);
  return s ? ([s.section, s.sub].filter(Boolean).join(' › ') || 'Début du fichier') : 'Autres';
}
function _asExplain(info) {
  if (!info) return '';
  const t = info.comment || (info.subLong && info.subLong !== info.sub ? info.subLong : '');
  return t ? '<div class="as-expl">' + _asEsc(t) + '</div>' : '';
}

// ── Montrer dans la page / messages ──
let _asMsgText = '', _asMsgTimer = null;
function _asMsg(t) {
  _asMsgText = t;
  const m = _asPanel && _asPanel.querySelector('.as-msg');
  if (m) m.textContent = t;
  clearTimeout(_asMsgTimer);
  _asMsgTimer = setTimeout(() => { _asMsgText = ''; const mm = _asPanel && _asPanel.querySelector('.as-msg'); if (mm) mm.textContent = ''; }, 6000);
}
function _asShowEls(els) {
  const vis = (els || []).filter(e => e.isConnected && e.getClientRects().length);
  if (!vis.length) { _asMsg('Pas affiché en ce moment : ouvre l\'endroit de l\'appli concerné, puis réessaie.'); return; }
  vis[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  vis.forEach(e => e.classList.add('as-show'));
  setTimeout(() => vis.forEach(e => e.classList.remove('as-show')), 1800);
  _asMsg(vis.length > 1 ? vis.length + ' éléments clignotent en rose.' : 'L\'élément clignote en rose.');
}

// ── Général ou précis ──
// GÉNÉRAL = règle qui vise toute l'appli d'un coup : balises seules (*, body, button, input…), :root, barres de
// défilement, ou classes partagées par toute l'appli (AS_GENERAL_CLASSES : boutons d'action, fenêtres, menus…).
// PRÉCIS = tout le reste (un composant ou un endroit précis). Affiché partout par une étiquette de couleur.
const AS_GENERAL_CLASSES = new Set(['btn-action', 'btn-secondary', 'btn-danger-action', 'btn-neutral-action', 'btn-icon', 'btn-icon-square',
  'btn-disabled', 'btn-plus-green', 'modal-overlay', 'modal-box', 'modal-box-sm', 'modal-box-md', 'modal-header', 'modal-body', 'modal-actions',
  'modal-text-input', 'modal-close', 'ctx-menu', 'ctx-menu-item', 'ctx-danger', 'ctx-green', 'ctx-active', 'tab-btn', 'size-btn', 'size-btn-sm',
  'sort-btn', 'lucide', 'tl-toolbar-btn']);
function _asSelGeneral(sel) {
  const parts = _asSplitTop(String(sel || ''));
  return parts.length > 0 && parts.every(p => _asCompounds(p).every(c => {
    const d = _asParseCompound(c);
    if (d.ids.length) return false;
    return d.cls.filter(x => !AS_GENERIC_STATES.has(x) && !AS_MODE_NAMES[x]).every(x => AS_GENERAL_CLASSES.has(x) || /^(color-picker|lucide)/.test(x));
  }));
}
function _asScope(en) {
  if (!en._scope) en._scope = _asSelGeneral(en.sel) ? 'general' : 'specific';
  return en._scope;
}
const AS_BADGE_GEN = '<span class="as-badge as-gen">GÉNÉRAL</span>', AS_BADGE_SPE = '<span class="as-badge as-spe">PRÉCIS</span>';
function _asScopeBadge(en) { return _asScope(en) === 'general' ? AS_BADGE_GEN : AS_BADGE_SPE; }
// La valeur actuelle d'un réglage vient-elle d'une règle générale (de style.css ou d'un de tes réglages forcés de groupe) ?
function _asWinIsGeneral(el, win) {
  if (!win) return false;
  if (win.general) return _asCur.rules[win.general].sel !== _asBestSel(el);
  return !!(win.m && _asScope(win.m.en) === 'general');
}
function _asWinBadge(el, win) {
  if (!win) return '<span class="as-badge as-inh">HÉRITÉ</span>';
  if (win.inline) return '<span class="as-badge as-spe">PROGRAMME</span>';
  if (win.general) return _asWinIsGeneral(el, win) ? '<span class="as-badge as-gen">GÉNÉRAL · FORCÉ</span>' : '<span class="as-badge as-spe">PRÉCIS · FORCÉ</span>';
  return _asScopeBadge(win.m.en);
}
// Catégories de l'onglet « Réglages généraux ». « Grisés » regroupe TOUTES les règles d'éléments désactivés
// (générales et précises : chaque type de bouton a la sienne) ; les autres catégories, les règles générales seulement.
const AS_GEN_CATS = [
  ['global', 'Toute l\'appli (police, gras, texte, fond de page…)', 'body'],
  ['buttons', 'Tous les boutons', 'button'],
  ['disabled', 'Boutons et éléments grisés / désactivés (tous les endroits)', 'button:disabled'],
  ['inputs', 'Champs de saisie', 'input, textarea, select'],
  ['windows', 'Fenêtres (modals)', '.modal-box'],
  ['menus', 'Menus (clic droit, déroulants)', '.ctx-menu'],
  ['icons', 'Icônes', 'svg.lucide'],
  ['scroll', 'Barres de défilement', ''],
  ['other', 'Autres règles générales', ''],
];
function _asGenCat(en) {
  if (en._cat !== undefined) return en._cat;
  const t = en.sel.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
  let c = null;
  if (/disabled/.test(t)) c = 'disabled';
  else if (_asScope(en) !== 'general') c = null;
  else if (/scrollbar/.test(t)) c = 'scroll';
  else if (/\bsvg\b|lucide|\bpath\b/.test(t)) c = 'icons';
  else if (/\b(input|textarea|select|option)\b|modal-text-input|placeholder/.test(t)) c = 'inputs';
  else if (/\bbutton\b|\.btn-|tab-btn|size-btn|sort-btn|toolbar-btn/.test(t)) c = 'buttons';
  else if (/\.modal-/.test(t)) c = 'windows';
  else if (/\.ctx-/.test(t)) c = 'menus';
  else if (/(^|,)\s*(\*|html|body|:root)/.test(t)) c = 'global';
  else c = 'other';
  en._cat = c;
  return c;
}
let _asGenOpen = {};
function _asRenderGeneral() {
  const idx = _asIndexRules();
  let h = '<div class="as-hint">' + AS_BADGE_GEN + ' = s\'applique à toute l\'appli d\'un coup (ex. la police de tous les textes, tous les boutons grisés). '
    + AS_BADGE_SPE + ' = un seul élément ou un endroit précis : passe plutôt par l\'onglet « Réglages ». Clique une catégorie pour la déplier.</div>';
  const sec = (key, title, count, body) => '<div class="as-gen-cat' + (_asGenOpen[key] ? ' as-open' : '') + '">'
    + '<div class="as-gen-head" data-act="gen-toggle" data-key="' + key + '">' + (_asGenOpen[key] ? '▾ ' : '▸ ') + _asEsc(title)
    + (count != null ? ' <span class="as-n">(' + count + ')</span>' : '') + '</div>'
    + (_asGenOpen[key] ? '<div class="as-gen-body">' + body() + '</div>' : '') + '</div>';
  h += sec('vars', 'Couleurs de base de toute l\'appli (fond, cadres, texte, accent…) et polices Google', null, _asRenderVars);
  AS_GEN_CATS.forEach(([key, title, forceSel]) => {
    const list = idx.filter(en => _asGenCat(en) === key);
    if (!list.length && !forceSel) return;
    h += sec(key, title, list.length, () => list.map(_asXBlock).join('')
      + (forceSel ? '<div class="as-row"><button type="button" data-act="gen-force" data-sel="' + _asEsc(forceSel) + '" data-label="' + _asEsc(title) + '">'
        + '+ Forcer une même valeur sur : ' + _asEsc(title.charAt(0).toLowerCase() + title.slice(1)) + '</button></div>' : ''));
  });
  h += sec('forced', 'Tes réglages forcés (de groupe ou d\'un élément précis)', Object.keys(_asCur.rules).length, _asRenderRules);
  return h;
}

// ── Inspecteur (onglet « Inspecteur détaillé », mode avancé) ──
// Pour l'élément cliqué : ses états (classes d'état ou survol/focus trouvés dans les règles qui le visent), puis
// pour chaque réglage la règle qui l'emporte (cascade CSS : !important, spécificité, ordre) et la règle à
// modifier : la sienne la plus précise (celle de l'état choisi hors « Comme affiché »), en !important si une
// autre gagnerait ; si rien ne s'applique quand même (vérifié pour l'état affiché), réglage groupé forcé
// sur cet élément. Les états sont simulés en ajoutant/retirant la classe le temps du calcul (synchrone).
const AS_NOW = { key: 'now', label: 'Comme affiché maintenant', add: [], rm: [], ps: [] };
const AS_DYN_PS = ['hover', 'focus', 'focus-visible', 'focus-within', 'active', 'disabled', 'checked'];
const AS_SHORTHANDS = {
  'background-color': ['background'], 'background-image': ['background'], 'border-color': ['border'], 'border-width': ['border'],
  'border-style': ['border'], 'font-size': ['font'], 'font-family': ['font'], 'font-weight': ['font'], 'font-style': ['font'],
  'line-height': ['font'], 'outline-color': ['outline'],
};
let _asInspEl = null, _asInspChain = [], _asInspStates = [AS_NOW], _asInspStateKey = 'now', _asInspCache = {}, _asInspAdvanced = false;
let _asInspScope = {}; // propriété → 'general' quand on choisit de changer la règle générale (« partout »)
function _asSpec(sel) {
  let a = 0, b = 0, c = 0;
  let s = sel.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  s = s.replace(/:(not|is|has|matches)\(((?:[^()]|\([^()]*\))*)\)/g, (m, fn, args) => {
    const best = _asSplitTop(args).map(_asSpec).reduce((x, y) => (_asCmpSpec(x, y) >= 0 ? x : y), [0, 0, 0]);
    a += best[0]; b += best[1]; c += best[2];
    return '';
  });
  s = s.replace(/\[[^\]]*\]/g, () => { b++; return ''; });
  s = s.replace(/::[\w-]+(\([^)]*\))?|:(before|after|first-line|first-letter)(?![\w-])/g, () => { c++; return ''; });
  s = s.replace(/#(?:\\.|[\w-])+/g, () => { a++; return ''; });
  s = s.replace(/\.(?:\\.|[\w-])+/g, () => { b++; return ''; });
  s = s.replace(/:[\w-]+(\([^)]*\))?/g, () => { b++; return ''; });
  c += (s.match(/[a-zA-Z][\w-]*/g) || []).length;
  return [a, b, c];
}
function _asCmpSpec(x, y) { return (x[0] - y[0]) || (x[1] - y[1]) || (x[2] - y[2]); }
function _asTokRe(el) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokens = [...el.classList].filter(c => !/^as-/.test(c)).map(c => '\\.' + esc(c));
  if (el.id) tokens.push('#' + esc(el.id));
  return tokens.length ? new RegExp('(' + tokens.join('|') + ')(?![\\w-])') : null;
}
function _asMediaOk(en) {
  if (!en.media) return true;
  try { return window.matchMedia(en.media).matches; } catch (e) { return true; }
}
function _asWithState(el, st, fn) {
  const added = st.add.filter(c => !el.classList.contains(c)), removed = st.rm.filter(c => el.classList.contains(c));
  added.forEach(c => el.classList.add(c));
  removed.forEach(c => el.classList.remove(c));
  try { return fn(); } finally { added.forEach(c => el.classList.remove(c)); removed.forEach(c => el.classList.add(c)); }
}
function _asPartMatches(el, p, ps) {
  if (_asPseudoElIdx(p) >= 0) return false;
  let q = p;
  if (ps.length) q = q.replace(new RegExp(':(' + ps.join('|') + ')(?![\\w(-])', 'g'), '').trim();
  try { return !!q && el.matches(q); } catch (e) { return false; }
}
function _asRulesInState(el, st) {
  return _asWithState(el, st, () => {
    const out = [];
    _asIndexRules().forEach((en, order) => {
      if (!_asMediaOk(en)) return;
      let best = null;
      _asSplitTop(en.sel).forEach(p => {
        if (!_asPartMatches(el, p, st.ps)) return;
        const sp = _asSpec(p);
        if (!best || _asCmpSpec(sp, best) > 0) best = sp;
      });
      if (best) out.push({ en, spec: best, order });
    });
    return out;
  });
}
function _asInspMatched(st) {
  return _asInspCache[st.key] || (_asInspCache[st.key] = _asRulesInState(_asInspEl, st));
}
function _asOwnRules(el, matched) {
  const tokRe = _asTokRe(el);
  if (!tokRe) return [];
  return matched.filter(m => _asSplitTop(m.en.sel).some(p => _asPseudoElIdx(p) < 0 && tokRe.test(_asLastCompound(p))));
}
function _asStatesFor(el) {
  const own = new Set(el.classList), tokRe = _asTokRe(el), map = new Map();
  const add = (addCls, rmCls, ps) => {
    const key = addCls.slice().sort().join('.') + '|' + rmCls.slice().sort().join('.') + '|' + ps.slice().sort().join(':');
    if (key === '||' || map.has(key)) return;
    const label = addCls.map(c => AS_STATE_NAMES[c] || AS_MODE_NAMES[c] || _asClassLabel(c))
      .concat(rmCls.map(c => 'pas ' + (AS_STATE_NAMES[c] || _asClassLabel(c))), ps.map(x => AS_PSEUDO_NAMES[x] || x)).join(', ');
    map.set(key, { key, label: label.charAt(0).toUpperCase() + label.slice(1), add: addCls, rm: rmCls, ps });
  };
  if (tokRe) {
    _asIndexRules().forEach(en => _asSplitTop(en.sel).forEach(p => {
      const last = _asLastCompound(p);
      if (!tokRe.test(last)) return;
      const d = _asParseCompound(last);
      if (d.pe.length) return;
      const addCls = d.cls.filter(c => !own.has(c));
      const ps = d.ps.filter(x => AS_DYN_PS.includes(x));
      if (addCls.length > 2 || (!addCls.length && !ps.length)) return;
      add(addCls, [], ps);
    }));
  }
  [...own].filter(c => AS_STATE_NAMES[c]).forEach(c => add([], [c], []));
  const nowIds = new Set(_asInspMatched(AS_NOW).map(m => m.en.id));
  const out = [AS_NOW];
  map.forEach(st => { if (out.length < 16 && _asInspMatched(st).some(m => !nowIds.has(m.en.id))) out.push(st); });
  return out;
}
function _asDeclIn(rule, prop) {
  const v = rule.style.getPropertyValue(prop);
  if (v) return { v: v.trim(), imp: rule.style.getPropertyPriority(prop) === 'important' };
  for (const sh of (AS_SHORTHANDS[prop] || [])) {
    const sv = rule.style.getPropertyValue(sh);
    if (sv) return { v: sv.trim(), imp: rule.style.getPropertyPriority(sh) === 'important' };
  }
  return null;
}
// Tes réglages groupés (forcés) qui touchent l'élément : ils passent devant tout le reste.
function _asGeneralFor(el, prop) {
  let found = null;
  _asSortedRules(_asCur).forEach(r => {
    if (!r.props[prop]) return;
    const q = _asQuerySel(r.sel);
    try { if (q && el.matches(q)) found = r.id; } catch (e) {}
  });
  return found;
}
function _asWinnerFor(el, matched, prop) {
  const g = _asGeneralFor(el, prop);
  if (g) return { general: g };
  let best = null;
  matched.forEach(m => {
    const d = _asDeclIn(m.en.rule, prop);
    if (!d) return;
    const c = { m, d };
    if (!best || (d.imp !== best.d.imp ? d.imp : (_asCmpSpec(m.spec, best.m.spec) || (m.order - best.m.order)) > 0)) best = c;
  });
  const iv = el.style && el.style.getPropertyValue(prop);
  if (iv && !(best && best.d.imp)) return { inline: iv.trim() };
  return best;
}
function _asBestSel(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  const cls = [...el.classList].filter(c => !/^as-/.test(c) && !AS_STATE_NAMES[c]).map(c => '.' + CSS.escape(c));
  const tag = el.tagName.toLowerCase();
  if (cls.length) return tag + cls.join('');
  let anc = el.parentElement;
  while (anc && anc !== document.body && !anc.id && !anc.classList.length) anc = anc.parentElement;
  if (!anc || anc === document.body) return tag;
  return (anc.id ? '#' + CSS.escape(anc.id) : '.' + CSS.escape(anc.classList[0])) + ' ' + tag;
}
function _asTargetFor(el, st, matched, win, nowIds, prop) {
  const best = _asBestSel(el);
  if (win && win.general && _asCur.rules[win.general].sel === best) return { rid: win.general };
  // Réglage forcé propre à l'élément (avec son contenu) : quand la valeur vient d'un réglage forcé de groupe, et pour
  // la police, la graisse et la couleur du texte d'un bouton, que style.css impose élément par élément (sinon le
  // texte à l'intérieur ne changerait pas).
  if ((win && win.general) || AS_ALWAYS_DEEP.includes(prop) || (prop === 'color' && el.closest('button'))) return { newrule: best };
  if (win && win.inline) return { newrule: _asBestSel(el) };
  const own = _asOwnRules(el, matched);
  let pool = own;
  if (st.key !== 'now') { const sp = own.filter(m => !nowIds.has(m.en.id)); if (sp.length) pool = sp; }
  if (win && win.m && pool.includes(win.m)) return { eid: win.m.en.id };
  if (!pool.length) return { newrule: _asBestSel(el) };
  const t = pool.reduce((a, b) => ((_asCmpSpec(b.spec, a.spec) || (b.order - a.order)) > 0 ? b : a));
  const beats = !!(win && win.m && (win.d.imp || (_asCmpSpec(win.m.spec, t.spec) || (win.m.order - t.order)) > 0));
  return { eid: t.en.id, imp: beats };
}
function _asInspect(el) {
  _asInspEl = el;
  _asInspCache = {};
  _asInspStateKey = 'now';
  _asInspAdvanced = false;
  _asInspScope = {};
  _asPickCandidates = _asCandidates(el);
  _asInspStates = _asStatesFor(el);
  if (_asTab !== 'simple') _asTab = 'inspect';
  _asXOpen = null;
}
function _asRenderInspect() {
  let h = '<div class="as-row"><button type="button" data-act="pick" class="as-big' + (_asPicking ? ' as-armed' : '') + '">'
    + (_asPicking ? 'Clique maintenant un élément de l\'appli… (Échap = annuler)' : 'Cliquer un élément de l\'appli à modifier') + '</button></div>';
  const el = _asInspEl;
  if (!el) {
    return h + '<div class="as-hint">Clique ce bouton, puis n\'importe quoi dans l\'appli (bouton, case, texte, cadre, icône…). '
      + 'Tu verras son nom, la partie de l\'appli où il se trouve, à quoi il sert, ses différents états (survol, cochée…) et tous ses réglages.</div>';
  }
  if (!el.isConnected) return h + '<div class="as-hint">L\'appli a redessiné cet élément entre-temps : clique-le à nouveau.</div>';
  _asInspChain = [];
  for (let x = el; x && x !== document.body && x !== document.documentElement && _asInspChain.length < 6; x = x.parentElement) _asInspChain.unshift(x);
  const st = _asInspStates.find(s => s.key === _asInspStateKey) || AS_NOW;
  const matched = _asInspMatched(st), nowMatched = _asInspMatched(AS_NOW), nowIds = new Set(nowMatched.map(m => m.en.id));
  const own = _asOwnRules(el, nowMatched);
  const main = own.length ? own.reduce((a, b) => ((_asCmpSpec(a.spec, b.spec) || (b.order - a.order)) > 0 ? b : a)) : null;
  const info = main ? _asSrcInfo(main.en) : null;
  const txt = _asElText(el);
  h += '<div class="as-crumbs">' + _asInspChain.map((x, i) => '<button type="button" data-act="insp-anc" data-i="' + i + '" class="as-chip' + (x === el ? ' as-on' : '') + '">'
    + _asEsc(_asElName(x)) + '</button>').join('<span class="as-n">›</span>') + '</div>'
    + '<div class="as-hint">Du bloc le plus grand (à gauche) à l\'élément cliqué (en bleu) : clique un nom pour régler plutôt ce bloc-là.</div>'
    + '<div class="as-insp-title">' + _asEsc(_asElName(el)) + '</div>'
    + (txt ? '<div class="as-n">' + _asEsc(txt) + '</div>' : '')
    + (info && (info.section || info.sub) ? '<div class="as-where">Partie de l\'appli : ' + _asEsc([info.section, info.sub].filter(Boolean).join(' › ')) + '</div>' : '')
    + _asExplain(info)
    + '<div class="as-row"><button type="button" data-act="insp-show">Montrer dans la page</button>'
    + (_asPickCandidates && _asPickCandidates.icon ? '<button type="button" data-act="icon-from-pick" data-icon="' + _asEsc(_asPickCandidates.icon) + '">Changer le dessin de cette icône</button>' : '')
    + '</div>';
  h += '<div class="as-grp">État à régler</div><div class="as-chips as-chips-free">'
    + _asInspStates.map(s => '<button type="button" data-act="insp-state" data-key="' + _asEsc(s.key) + '" class="as-chip' + (s.key === st.key ? ' as-on' : '') + '">' + _asEsc(s.label) + '</button>').join('')
    + '</div>'
    + (st.key !== 'now' ? '<div class="as-hint">Tu règles l\'élément quand il est : ' + _asEsc(st.label.toLowerCase()) + '. Ses autres états ne changent pas.</div>' : '')
    + '<div class="as-hint">Survole un réglage : tout ce qu\'il change s\'entoure de pointillés roses. « Vient de » = la règle qui donne la valeur actuelle : '
    + AS_BADGE_SPE + ' propre à cet endroit, ou ' + AS_BADGE_GEN + ' commune à toute l\'appli (tu choisis alors de changer pour cet élément seulement ou partout).</div>';
  const isSvg = !!el.closest('svg');
  const cs = getComputedStyle(el);
  AS_PROPS.forEach(([g, props]) => {
    if (g === 'Icônes (SVG)' && !isSvg) return;
    h += '<div class="as-grp">' + _asEsc(g) + '</div>';
    props.forEach(([prop, label, kind]) => {
      if (prop === 'content') return;
      const win = _asWinnerFor(el, matched, prop);
      const winGen = _asWinIsGeneral(el, win);
      const scopeGen = winGen && _asInspScope[prop] === 'general';
      const tgt = scopeGen ? (win.general ? { rid: win.general } : { eid: win.m.en.id }) : _asTargetFor(el, st, matched, win, nowIds, prop);
      const stored = tgt.eid ? ((_asCur.edits[tgt.eid] || {}).props || {})[prop] : tgt.rid ? (_asCur.rules[tgt.rid] || { props: {} }).props[prop] : '';
      const val = String(stored || '').replace(/\s*!important\s*$/i, '');
      const cur = st.key === 'now' ? cs.getPropertyValue(prop).trim() : (win && win.d ? win.d.v : win && win.inline ? win.inline : cs.getPropertyValue(prop).trim());
      const src = !win ? 'hérité du bloc qui le contient (ou valeur par défaut)'
        : win.general ? 'ton réglage groupé « ' + (_asCur.rules[win.general].label || _asCur.rules[win.general].sel) + ' »'
        : win.inline ? 'le programme lui-même (ton réglage sera forcé)'
        : _asRuleTitle(win.m.en);
      const tsel = tgt.eid ? (_asRuleById(tgt.eid) || {}).sel || '' : tgt.rid ? _asCur.rules[tgt.rid].sel : tgt.newrule;
      h += '<div class="as-iprop"' + (tgt.eid ? ' data-eid="' + tgt.eid + '"' : tgt.rid ? ' data-rid="' + tgt.rid + '"' : ' data-newrule="' + _asEsc(tgt.newrule) + '"')
        + (tgt.imp ? ' data-imp="1"' : '') + (st.key === 'now' && !scopeGen ? ' data-verify="' + prop + '"' : '') + ' data-flash="' + _asEsc(tsel) + '">'
        + _asPropRow(prop, label, kind, val, cur)
        + '<div class="as-src">' + _asWinBadge(el, win) + ' Vient de : ' + _asEsc(src) + '</div>'
        + (winGen ? '<div class="as-scope" data-sprop="' + prop + '">Changer : '
          + '<button type="button" data-act="insp-scope" data-v="local" class="as-chip' + (scopeGen ? '' : ' as-on') + '">pour cet élément seulement</button>'
          + '<button type="button" data-act="insp-scope" data-v="general" class="as-chip' + (scopeGen ? ' as-on' : '') + '">partout dans l\'appli (règle générale)</button></div>' : '')
        + '</div>';
    });
  });
  h += '<div class="as-row"><button type="button" data-act="insp-adv">' + (_asInspAdvanced ? 'Masquer' : 'Voir') + ' toutes les règles de l\'appli qui le concernent (avancé)</button></div>';
  if (_asInspAdvanced) h += _asRenderPickAdvanced();
  return h;
}
function _asRenderPickAdvanced() {
  const pc = _asPickCandidates;
  if (!pc) return '';
  return '<div class="as-pick">'
    + '<div class="as-grp">Règles qui s\'appliquent à cet élément (' + pc.now.length + ')</div>' + pc.now.map(_asXBlock).join('')
    + '<div class="as-grp">Ses autres états et variantes (' + pc.other.length + ')</div>'
    + (pc.other.length ? pc.other.map(_asXBlock).join('') : '<div class="as-hint">Aucun.</div>')
    + (!_asTech ? '' : '<div class="as-grp">Créer un réglage forcé (écrase aussi les états)</div>'
      + pc.list.map((c, i) => '<div class="as-cand" data-act="cand" data-i="' + i + '" data-flash="' + _asEsc(c.sel) + '">'
        + '<code>' + _asEsc(c.sel) + '</code> <span class="as-n">' + c.n + ' élément' + (c.n > 1 ? 's' : '') + '</span><div class="as-who">' + _asEsc(c.who) + '</div></div>').join(''))
    + '</div>';
}
// Après un réglage de l'état affiché : s'il ne s'applique pas (une autre règle l'emporte), il est déplacé dans
// un réglage groupé forcé sur cet élément.
function _asVerifyInsp(row) {
  const w = row && row.closest('[data-verify]');
  if (!w || !w.dataset.eid || !_asInspEl || !_asInspEl.isConnected) return;
  const prop = w.dataset.verify, val = row.querySelector('[data-pv]').value.trim();
  if (!val) return;
  const win = _asWinnerFor(_asInspEl, _asInspMatched(AS_NOW), prop);
  if (!win || win.general || (win.m && win.m.en.id === w.dataset.eid)) return;
  const ed = _asCur.edits[w.dataset.eid];
  if (ed) delete ed.props[prop];
  const sel = _asBestSel(_asInspEl);
  let id = Object.keys(_asCur.rules).find(k => _asCur.rules[k].sel === sel);
  if (!id) {
    id = _asNewId('r');
    const max = Object.values(_asCur.rules).reduce((m, r) => Math.max(m, r.order), 0);
    _asCur.rules[id] = { sel, label: _asElName(_asInspEl), order: max + 1, deep: !!_asInspEl.closest('button'), props: {} };
  }
  _asCur.rules[id].props[prop] = val.replace(/\s*!important\s*$/i, '');
  _asCommit();
  _asMsg('Une autre règle de l\'appli prenait le dessus : ton réglage est forcé sur cet élément.');
  _asRender();
}

// ── Mode simple (onglet « Réglages », par défaut — demandé 2026-12-02) ──
// L'inspecteur détaillé était trop compliqué et ses réglages parfois sans effet (une autre règle de style.css
// l'emportait). Ici : seulement les réglages essentiels, et chaque réglage est un réglage FORCÉ (rules) sur l'élément
// cliqué et ses semblables, dans l'état choisi : il passe toujours devant style.css. Un réglage de l'état
// « Comme affiché » vaut aussi pour les autres états (survol…), sauf si on règle cet état à part (sélecteur plus
// précis). Les anciens onglets restent derrière la case « Mode avancé ».
// Seuls les réglages qui ont une valeur réelle sur l'élément sont affichés (pas d'ombre → pas de ligne « Ombre ») ;
// les autres sont proposés dans « + Ajouter un réglage » (demandé 2026-12-02), cf _asSimpleIsDefault.
const AS_SIMPLE_PROPS = [
  ['Couleurs', [['background', 'Couleur du fond'], ['color', 'Couleur du texte'], ['opacity', 'Opacité']]],
  ['Texte', [['font-size', 'Taille du texte'], ['font-family', 'Police'], ['font-weight', 'Gras'], ['text-align', 'Alignement du texte'],
    ['font-style', 'Italique'], ['text-decoration', 'Souligné / barré'], ['text-transform', 'MAJUSCULES / minuscules']]],
  ['Bordure', [['border', 'Bordure (épaisseur, style, couleur)'], ['border-radius', 'Arrondi des coins']]],
  ['Taille et espacement', [['width', 'Largeur'], ['height', 'Hauteur'], ['padding', 'Marge intérieure'], ['margin', 'Marge extérieure'],
    ['gap', 'Espace entre ce qu\'il contient']]],
  ['Effets', [['box-shadow', 'Ombre / halo'], ['filter', 'Luminosité, contraste, flou…']]],
];
const AS_SIMPLE_ICON_PROPS = [
  ['Icône', [['stroke', 'Couleur de l\'icône'], ['fill', 'Remplissage'], ['stroke-width', 'Épaisseur du trait'], ['width', 'Largeur'], ['height', 'Hauteur'],
    ['opacity', 'Opacité'], ['margin', 'Marge extérieure'], ['filter', 'Luminosité, contraste, flou…']]],
];
// « + Ajouter un réglage » = les réglages ci-dessus non affichés (valeur vide / par défaut) et utiles pour cet élément.
// Ne jamais y remettre de réglage rarement utile (« plein de trucs ne servent à rien », 2026-12-02).
const _asSExtra = new Set(); // 'sélecteur|propriété' ajoutés par « + Ajouter un réglage », pas encore réglés (✕ = fermer)
// Le texte peut-il bouger avec l'alignement ? Non si l'élément est exactement aussi large que son contenu (ex. bouton
// Mode). Mesure : largeur réelle comparée à la largeur « juste le contenu » (style posé puis remis aussitôt, sans affichage).
function _asAlignable(el) {
  if (!el || el.tagName.toLowerCase() === 'svg' || !(el.textContent || '').trim()) return false;
  const prev = el.getAttribute('style'), w0 = el.getBoundingClientRect().width;
  [['width', 'max-content'], ['min-width', '0'], ['max-width', 'none'], ['flex', 'none']].forEach(([p, v]) => el.style.setProperty(p, v, 'important'));
  const w1 = el.getBoundingClientRect().width;
  if (prev === null) el.removeAttribute('style'); else el.setAttribute('style', prev);
  return Math.abs(w0 - w1) > 4; // plus large que le texte, ou texte sur plusieurs lignes
}
// Réglage sans valeur réelle (rien, ou valeur par défaut) → pas affiché d'office. ctx = { text, alignable, cs }
function _asSimpleIsDefault(prop, v, ctx) {
  v = String(v || '').trim();
  const zero = s => !s || _asSplitSpace(s).every(t => /^-?0(\.0+)?(px|%|em|rem)?$/.test(t));
  switch (prop) {
    case 'color': case 'font-size': case 'font-family': return !ctx.text;
    case 'font-weight': return !ctx.text || (+v < 600 && v !== 'bold');
    case 'text-align': return !ctx.alignable || /^(start|left|-webkit-auto|auto)?$/.test(v);
    case 'font-style': return v === '' || v === 'normal';
    case 'text-decoration': return !v || /^none/.test(v);
    case 'text-transform': return !v || v === 'none';
    case 'background': return !v || /^(none|transparent|rgba\(0, 0, 0, 0\))$/.test(v);
    case 'opacity': return v === '' || +v === 1;
    case 'border': { const b = _asParseBorder(v); return b.style === 'none' || !b.w; }
    case 'border-radius': case 'padding': case 'margin': return zero(v);
    case 'gap': return v === 'normal' || zero(v);
    case 'box-shadow': case 'filter': case 'fill': return !v || v === 'none';
    case 'stroke': case 'stroke-width': return false;
  }
  return true; // largeur, hauteur… : seulement sur demande
}
// Réglage utile pour cet élément (sinon jamais proposé, ex. « Gras » sur un cadre sans texte).
function _asSimplePossible(prop, ctx) {
  if (['color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-transform'].includes(prop)) return ctx.text;
  if (prop === 'text-align') return ctx.alignable;
  if (prop === 'gap') return !ctx.cs || /flex|grid/.test(ctx.cs.display);
  return true;
}
// Alignement d'un élément en flex : text-align ne déplace pas son contenu → même choix posé sur la répartition flex.
const AS_ALIGN_FLEX = { left: 'flex-start', start: 'flex-start', center: 'center', right: 'flex-end', end: 'flex-end' };
function _asSyncAlign(wrap, r, prop, val) {
  if (prop !== 'text-align' || !wrap || !r) return;
  const p = wrap.dataset.jc === 'row' ? 'justify-content' : wrap.dataset.jc === 'col' ? 'align-items' : null;
  if (!p) return;
  const m = AS_ALIGN_FLEX[String(val || '').trim()];
  if (m) r.props[p] = m; else delete r.props[p];
}
let _asSClicked = null; // élément réellement cliqué (peut être DANS l'élément réglé, ex. texte ou icône d'un bouton)
// Sélecteur du réglage forcé : l'élément et ses semblables (_asBestSel), ses classes d'état actuelles, puis l'état choisi.
// Une icône est limitée au type d'élément qui la contient (sinon toutes les icônes de ce dessin de l'appli).
function _asSimpleSel(el, st) {
  let base = _asBestSel(el);
  if (el.tagName.toLowerCase() === 'svg' && el.parentElement && el.parentElement !== document.body) base = _asBestSel(el.parentElement) + ' ' + base;
  const now = [...el.classList].filter(c => AS_STATE_NAMES[c] && !/^as-/.test(c));
  const cls = [...new Set(now.concat(st.add))].filter(c => !st.rm.includes(c));
  return base + cls.map(c => '.' + CSS.escape(c)).join('') + st.rm.map(c => ':not(.' + CSS.escape(c) + ')').join('') + st.ps.map(p => ':' + p).join('');
}
// Valeur affichée « Actuellement » : celle de l'écran pour l'état affiché, sinon celle que donnerait style.css dans cet état.
function _asSimpleCur(el, st, prop, cs) {
  if (st.key === 'now') {
    if (prop === 'background') return cs.backgroundImage && cs.backgroundImage !== 'none' ? cs.backgroundImage : cs.backgroundColor;
    if (prop === 'border') return cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor;
    return cs.getPropertyValue(prop).trim();
  }
  const win = _asWinnerFor(el, _asInspMatched(st), prop);
  if (win && win.d) return win.d.v;
  if (win && win.inline) return win.inline;
  return _asSimpleCur(el, AS_NOW, prop, cs);
}
// Supprime un réglage forcé qui n'a plus aucune valeur (après un ✕ / ↺ Origine en mode simple ou dans Mes modifications).
function _asDropEmptyRule(id) {
  const r = _asCur.rules[id];
  if (r && !Object.keys(r.props).some(k => String(r.props[k] == null ? '' : r.props[k]).trim())) delete _asCur.rules[id];
}
function _asRenderSimple() {
  let h = '<div class="as-row"><button type="button" data-act="pick" class="as-big' + (_asPicking ? ' as-armed' : '') + '">'
    + (_asPicking ? 'Clique maintenant un élément de l\'appli… (Échap = annuler)' : 'Cliquer un élément de l\'appli à modifier') + '</button></div>';
  const el = _asInspEl;
  // Onglet unique « Réglages » : sans élément choisi, la page « toute l'appli » ; avec, ses réglages + « Retour ».
  if (!el) {
    return h + '<div class="as-hint">Clique ce bouton, puis n\'importe quoi dans l\'appli (bouton, case, texte, cadre, icône…) pour régler juste cet élément. '
      + '« ↺ Origine » enlève un réglage ; tout ce que tu as changé est dans « Mes modifications ».</div>' + _asRenderSGeneral();
  }
  h += '<div class="as-row"><button type="button" data-act="s-back">← Retour aux réglages de toute l\'appli</button></div>';
  if (!el.isConnected) return h + '<div class="as-hint">L\'appli a redessiné cet élément entre-temps : clique-le à nouveau.</div>';
  const from = _asSClicked && _asSClicked.isConnected && el.contains(_asSClicked) ? _asSClicked : el;
  _asInspChain = [];
  for (let x = from; x && x !== document.body && x !== document.documentElement && _asInspChain.length < 6; x = x.parentElement) _asInspChain.unshift(x);
  const st = _asInspStates.find(s => s.key === _asInspStateKey) || AS_NOW;
  const sel = _asSimpleSel(el, st);
  const n = _asCount(_asQuerySel(sel));
  const own = _asOwnRules(el, _asInspMatched(AS_NOW));
  const main = own.length ? own.reduce((a, b) => ((_asCmpSpec(a.spec, b.spec) || (b.order - a.order)) > 0 ? b : a)) : null;
  const info = main ? _asSrcInfo(main.en) : null;
  const txt = _asElText(el);
  h += '<div class="as-crumbs">' + _asInspChain.map((x, i) => '<button type="button" data-act="insp-anc" data-i="' + i + '" class="as-chip' + (x === el ? ' as-on' : '') + '">'
    + _asEsc(_asElName(x)) + '</button>').join('<span class="as-n">›</span>') + '</div>'
    + '<div class="as-hint">Pas le bon élément ? Clique un autre nom ci-dessus (à gauche le bloc qui le contient, à droite ce qu\'il y a dedans).</div>'
    + '<div class="as-insp-title">' + _asEsc(_asElName(el)) + '</div>'
    + (txt ? '<div class="as-n">' + _asEsc(txt) + '</div>' : '')
    + (info && (info.section || info.sub) ? '<div class="as-where">Partie de l\'appli : ' + _asEsc([info.section, info.sub].filter(Boolean).join(' › ')) + '</div>' : '')
    + '<div class="as-row"><button type="button" data-act="insp-show">Montrer dans la page</button>'
    + (_asPickCandidates && _asPickCandidates.icon ? '<button type="button" data-act="icon-from-pick" data-icon="' + _asEsc(_asPickCandidates.icon) + '">Changer le dessin de cette icône</button>' : '')
    + '</div>';
  if (_asInspStates.length > 1) {
    h += '<div class="as-grp">État à régler</div><div class="as-chips as-chips-free">'
      + _asInspStates.map(s => '<button type="button" data-act="insp-state" data-key="' + _asEsc(s.key) + '" class="as-chip' + (s.key === st.key ? ' as-on' : '') + '">' + _asEsc(s.label) + '</button>').join('')
      + '</div><div class="as-hint">' + (st.key === 'now'
        ? 'Un réglage fait ici vaut aussi pour les autres états (survol…), sauf ceux que tu règles à part.'
        : 'Tu règles l\'élément quand il est : ' + _asEsc(st.label.toLowerCase()) + '.') + '</div>';
  }
  h += '<div class="as-where" data-flash="' + _asEsc(sel) + '">S\'applique à : ' + (n === 1 ? 'cet élément'
    : n > 1 ? n + ' éléments semblables (survole cette ligne pour les voir)' : 'ce type d\'élément (aucun n\'est dans cet état à l\'écran pour l\'instant)') + '</div>';
  const cs = getComputedStyle(el);
  return h + _asSimpleRows({ sel, label: _asElName(el) + (st.key === 'now' ? '' : ' — ' + st.label.toLowerCase()), icon: el.tagName.toLowerCase() === 'svg',
    el, cs, cur: p => _asSimpleCur(el, st, p, cs), n, hide: true });
}
// Lignes de réglages d'une cible (élément cliqué, groupe ou toute l'appli), toutes écrites dans le réglage forcé o.sel.
// o = { sel, label, gen (réglage général : passe après tout réglage précis), deep, icon, groups, el (élément de référence :
// seuls ses réglages qui ont une valeur sont affichés, les autres vont dans « + Ajouter un réglage »), cs, cur(prop), n, hide }
function _asSimpleRows(o) {
  const rid = Object.keys(_asCur.rules).find(k => _asCur.rules[k].sel === o.sel);
  const rule = rid ? _asCur.rules[rid] : null;
  const jc = o.cs && /flex/.test(o.cs.display) ? (/^column/.test(o.cs.flexDirection) ? 'col' : 'row') : '';
  const wrap = (rid ? ' data-rid="' + rid + '"' : ' data-newrule="' + _asEsc(o.sel) + '" data-label="' + _asEsc(o.label) + '"'
    + (o.gen ? ' data-gen="1"' : '') + (o.deep !== undefined ? ' data-deep="' + (o.deep ? '1' : '0') + '"' : '')) + (jc ? ' data-jc="' + jc + '"' : '');
  const isSet = p => !!(rule && String(rule.props[p] == null ? '' : rule.props[p]).trim());
  const key = p => o.sel + '|' + p;
  const row = (prop, plabel, cur) => '<div class="as-iprop"' + wrap + ' data-flash="' + _asEsc(o.sel) + '">'
    + _asPropRow(prop, plabel, '', isSet(prop) ? String(rule.props[prop]) : '', cur,
      !isSet(prop) && _asSExtra.has(key(prop)) ? '<button type="button" data-act="s-close" data-k="' + _asEsc(key(prop)) + '" class="as-danger" title="Fermer ce réglage">✕ Fermer</button>' : '')
    + '</div>';
  const filter = !o.groups && !!o.el;
  const ctx = filter ? { text: !!(o.el.textContent || '').trim() && !o.icon, alignable: _asAlignable(o.el), cs: o.cs } : null;
  const more = [];
  let h = '';
  (o.groups || (o.icon ? AS_SIMPLE_ICON_PROPS : AS_SIMPLE_PROPS)).forEach(([g, props]) => {
    let rows = '';
    props.forEach(([prop, plabel]) => {
      const cur = o.cur(prop);
      if (!filter || isSet(prop) || _asSExtra.has(key(prop)) || !_asSimpleIsDefault(prop, cur, ctx)) rows += row(prop, plabel, cur);
      else if (_asSimplePossible(prop, ctx)) more.push([prop, plabel]);
    });
    if (rows) h += (g ? '<div class="as-grp">' + _asEsc(g) + '</div>' : '') + rows;
  });
  if (o.hide) h += '<div class="as-iprop"' + wrap + '><div data-prop="display"><label class="as-check"><input type="checkbox" data-f="s-hide"'
    + (rule && rule.props.display === 'none' ? ' checked' : '') + '> Cacher ' + (o.n > 1 ? 'ces éléments' : 'cet élément') + '</label></div></div>';
  if (more.length) h += '<div class="as-row"><select data-f="s-addprop" data-sel="' + _asEsc(o.sel) + '"><option value="">+ Ajouter un réglage…</option>'
    + more.map(([p, l]) => '<option value="' + p + '">' + _asEsc(l) + '</option>').join('') + '</select></div>';
  return h;
}

// ── Réglages généraux (mode simple, demandé 2026-12-02) : valeurs par défaut de TOUTE l'appli + groupes courants ──
// Un réglage précis (élément cliqué) passe TOUJOURS devant : les généraux sont soit des variables de :root, soit des
// réglages forcés dont le sélecteur est dans :where() (spécificité nulle : seule reste celle de AS_EXCL, que tout
// réglage précis dépasse) et rangés en tête (ordre négatif, cf data-gen dans _asSetField) pour perdre les égalités.
const AS_SGEN_BUTTONS = ':where(button:not(.ctx-menu-item))';
const AS_SGEN_VARS = [
  ['Couleurs de base', ['--text', '--text-muted', '--text-faint', '--bg', '--surface', '--surface-2', '--surface-3', '--border',
    '--accent', '--accent-dim', '--accent-glow', '--danger', '--success']],
  ['Couleurs du bingo', ['--bingo-green', '--bingo-green-dim', '--bingo-line', '--bingo-glow']],
  ['Boutons « + … »', ['--plus-green', '--plus-blue', '--plus-green-soft', '--plus-gap']],
  ['Arrondi des coins', ['--radius', '--radius-lg']],
];
// Groupes courants : [nom, sélecteur, couleur du texte appliquée aussi au contenu (boutons)].
const AS_SGROUPS = [
  ['Tous les boutons', AS_SGEN_BUTTONS, true], ['Toutes les cases de bingo', ':where(.bingo-cell)'], ['Toutes les fenêtres', ':where(.modal-box)'],
  ['Tous les menus (clic droit, déroulants)', ':where(.ctx-menu)'], ['Lignes des menus', ':where(.ctx-menu-item)'],
  ['Champs de saisie', ':where(input, textarea, select)'], ['Toutes les icônes', ':where(svg.lucide)'],
  ['Images de la Tier List', ':where(.tl-img-card)'], ['Rangées de tiers', ':where(.tl-tier-row)'],
];
let _asSGroup = -1, _asSGroupHover = false;
let _asSOpen = {}; // rubriques dépliées de la page « toute l'appli » (une seule à la fois)
// Page affichée dans l'onglet « Réglages » tant qu'aucun élément n'est choisi : rubriques repliables (demandé 2026-12-02 :
// tout trouver facilement, sans multiplier les onglets). Le nombre de modifs de chaque rubrique est affiché sur son titre.
function _asRenderSGeneral() {
  const bodyCs = getComputedStyle(document.body), root = getComputedStyle(document.documentElement);
  const nRule = sel => { const id = Object.keys(_asCur.rules).find(k => _asCur.rules[k].sel === sel); return id ? Object.keys(_asCur.rules[id].props).length : 0; };
  const sec = (k, title, nMod, body) => '<div class="as-gen-head" data-act="s-sec" data-k="' + k + '">' + (_asSOpen[k] ? '▾ ' : '▸ ') + _asEsc(title)
    + (nMod ? ' <span class="as-mod">' + nMod + ' modif.</span>' : '') + '</div>' + (_asSOpen[k] ? '<div class="as-gen-body">' + body() + '</div>' : '');
  let h = '<div class="as-hint">…ou règle ici l\'apparence de toute l\'appli (clique une rubrique pour l\'ouvrir). Un réglage fait sur un élément précis '
    + 'passe toujours devant : une police choisie pour les cases de bingo reste la leur même si tu changes la police de toute l\'appli.</div>';
  h += sec('texte', 'Police et gras de tout le texte', nRule('*'), () => _asSimpleRows({ sel: '*', label: 'Toute l\'appli', gen: true, deep: false,
    groups: [['', [['font-family', 'Police de tout le texte'], ['font-weight', 'Gras pour tout le texte']]]], cur: p => bodyCs.getPropertyValue(p).trim() })
    + '<div class="as-hint">Ajouter des polices au choix (clic = ajouter / retirer) :</div><div class="as-colorctl">'
    + AS_GOOGLE_FONTS.map(f => '<button type="button" class="as-chip' + ((_asCur.fonts || '').split(',').map(x => x.trim()).includes(f) ? ' as-on' : '')
      + '" data-act="gfont" data-v="' + _asEsc(f) + '">' + _asEsc(f) + '</button>').join('') + '</div>');
  h += sec('boutons', 'Texte des boutons', nRule(AS_SGEN_BUTTONS), () => {
    const btn = _asFirstMatch(AS_SGEN_BUTTONS);
    return _asSimpleRows({ sel: AS_SGEN_BUTTONS, label: 'Tous les boutons', gen: true, deep: true,
      groups: [['', [['color', 'Couleur du texte de tous les boutons']]]], cur: p => btn ? getComputedStyle(btn).getPropertyValue(p).trim() : '' });
  });
  AS_SGEN_VARS.forEach(([g, names], i) => {
    h += sec('v' + i, g, names.filter(n => _asCur.vars[n]).length, () => names.map(name => '<div class="as-var" data-var="' + name + '">'
      + _asPropRow(name, AS_VAR_LABELS[name] || name, '', _asCur.vars[name] || '', root.getPropertyValue(name).trim()) + '</div>').join(''));
  });
  const nGroups = AS_SGROUPS.reduce((n, [, gs]) => n + nRule(gs) + nRule(gs + ':hover'), 0);
  h += sec('groupes', 'Régler un groupe d\'éléments d\'un coup (tous les boutons, toutes les cases…)', nGroups, () => {
    let g = '<div class="as-hint">Choisis un groupe : ses réglages s\'appliquent à tous les éléments de ce type (un réglage fait sur un élément précis reste prioritaire).</div>'
      + '<div class="as-chips as-chips-free">' + AS_SGROUPS.map(([l], i) => '<button type="button" data-act="sgroup" data-i="' + i + '" class="as-chip' + (i === _asSGroup ? ' as-on' : '') + '">' + _asEsc(l) + '</button>').join('') + '</div>';
    const grp = AS_SGROUPS[_asSGroup];
    if (grp) {
      const [gl, gs, gdeep] = grp, first = _asFirstMatch(gs), cs = first ? getComputedStyle(first) : null, n = _asCount(_asQuerySel(gs));
      g += '<div class="as-insp-title">' + _asEsc(gl) + '</div>'
        + '<div class="as-where" data-flash="' + _asEsc(gs) + '">' + (n > 0 ? n + ' à l\'écran en ce moment (survole cette ligne pour les voir)' : 'Aucun à l\'écran en ce moment') + '</div>'
        + '<div class="as-chips as-chips-free">' + [['0', 'Normal'], ['1', 'Au survol de la souris']].map(([v, l]) => '<button type="button" data-act="sgroup-hover" data-v="' + v + '" class="as-chip'
          + ((_asSGroupHover ? '1' : '0') === v ? ' as-on' : '') + '">' + l + '</button>').join('') + '</div>'
        + _asSimpleRows({ sel: _asSGroupHover ? gs + ':hover' : gs, label: gl + (_asSGroupHover ? ' — au survol' : ''), gen: true, deep: !!gdeep,
          icon: /svg/.test(gs), el: first, cs, cur: p => first ? _asSimpleCur(first, AS_NOW, p, cs) : '', n });
    }
    return g;
  });
  return h;
}

// ── Éditeurs visuels : chaque réglage se fait à la souris, sans connaître la syntaxe CSS ──
// Chaque ligne (_asPropRow) choisit un éditeur selon la propriété (_asEditorFor) : couleur, taille, marges par
// côté, bordure, ombre, filtre, transformation, fond, police, choix… Ses contrôles portent data-c ; à chaque
// mouvement, _asCtlChanged recompose la valeur CSS (_asCompose) et l'écrit comme une saisie. La valeur exacte
// (champ texte) n'apparaît qu'avec « Détails techniques », sauf pour les réglages vraiment techniques.
let _asTech = false; // case « Détails techniques » (noms CSS, sélecteurs, valeur exacte) — seulement en mode avancé
// Mode avancé retiré de l'interface (2026-12-02) : toujours faux. Les anciens onglets (inspecteur détaillé, règles
// générales, parcourir, CSS libre) ne sont plus accessibles ; leur code reste pour l'instant.
const _asAdvanced = false;
Object.assign(AS_PROP_LABELS, {
  'display': 'Affichage (visible ou caché)', 'background': 'Fond (couleur ou dégradé)', 'color': 'Couleur du texte', 'padding': 'Marge intérieure',
  'font-size': 'Taille du texte', 'gap': 'Espace entre les éléments', 'border': 'Bordure', 'border-radius': 'Arrondi des coins',
  'cursor': 'Curseur de la souris', 'width': 'Largeur', 'font-weight': 'Graisse (gras)', 'height': 'Hauteur', 'transition': 'Animation des changements',
  'flex': 'Part de la place occupée', 'flex-shrink': 'Peut rétrécir', 'flex-grow': 'Peut s\'agrandir', 'min-width': 'Largeur minimum',
  'font-family': 'Police', 'border-color': 'Couleur de bordure', 'text-align': 'Alignement du texte', 'min-height': 'Hauteur minimum',
  'max-width': 'Largeur maximum', 'opacity': 'Opacité', 'box-shadow': 'Ombre / halo', 'line-height': 'Hauteur de ligne',
  'letter-spacing': 'Espacement des lettres', 'margin-bottom': 'Marge en bas', 'z-index': 'Plan (devant / derrière)', 'max-height': 'Hauteur maximum',
  'margin': 'Marge extérieure', 'margin-left': 'Marge à gauche', 'margin-top': 'Marge en haut', 'margin-right': 'Marge à droite',
  'font-style': 'Italique', 'transform': 'Taille, rotation, décalage', 'text-transform': 'Majuscules / minuscules',
  'padding-top': 'Marge intérieure en haut', 'padding-right': 'Marge intérieure à droite', 'padding-left': 'Marge intérieure à gauche',
  'padding-bottom': 'Marge intérieure en bas', 'grid-template-columns': 'Colonnes de la grille', 'content': 'Contenu ajouté',
  'border-bottom': 'Bordure du bas', 'border-top': 'Bordure du haut', 'border-left': 'Bordure de gauche', 'border-right': 'Bordure de droite',
  '-webkit-appearance': 'Aspect du navigateur', 'appearance': 'Aspect du navigateur', 'inset': 'Position (haut, droite, bas, gauche)',
  'overscroll-behavior': 'Défilement en bout de liste', 'container-type': 'Conteneur', 'touch-action': 'Gestes tactiles', 'resize': 'Redimensionnable à la souris',
  'overflow-wrap': 'Coupure des mots longs', 'word-wrap': 'Coupure des mots longs', 'filter': 'Filtre (luminosité, flou…)', 'column-gap': 'Espace entre colonnes',
  'row-gap': 'Espace entre lignes', 'border-width': 'Épaisseur de bordure', 'background-image': 'Image ou dégradé de fond', 'background-color': 'Couleur de fond',
  'stroke': 'Couleur du trait (icônes)', 'fill': 'Remplissage (icônes)', 'stroke-width': 'Épaisseur du trait (icônes)', 'scrollbar-width': 'Barre de défilement',
  'list-style': 'Puces de liste', 'justify-self': 'Alignement horizontal', 'justify-items': 'Alignement horizontal du contenu', 'hyphens': 'Césure des mots',
  'grid-column': 'Colonnes occupées', 'font-variant-numeric': 'Style des chiffres', 'font': 'Police (tout en un)', 'flex-basis': 'Taille de départ',
  'border-top-width': 'Épaisseur de la bordure du haut', 'border-bottom-width': 'Épaisseur de la bordure du bas',
  'border-bottom-right-radius': 'Arrondi du coin bas droit', 'border-bottom-left-radius': 'Arrondi du coin bas gauche',
  'border-top-left-radius': 'Arrondi du coin haut gauche', 'border-top-right-radius': 'Arrondi du coin haut droit',
  '-webkit-line-clamp': 'Nombre de lignes maximum', '-webkit-font-smoothing': 'Lissage du texte', '-webkit-box-orient': 'Orientation (technique)',
  'page': 'Page (technique)', 'align-content': 'Alignement des lignes d\'éléments', 'word-break': 'Coupure des mots', 'white-space': 'Retour à la ligne',
  'visibility': 'Visibilité', 'outline': 'Contour', 'outline-offset': 'Écart du contour', 'text-decoration': 'Soulignement', 'text-shadow': 'Ombre du texte',
  'order': 'Ordre d\'affichage', 'caret-color': 'Couleur du curseur d\'écriture',
});
Object.assign(AS_CHOICES, {
  'display': [['none', 'Caché'], ['block', 'Visible (bloc)'], ['flex', 'Visible (éléments alignés)'], ['inline-block', 'Visible (dans la ligne)'],
    ['inline-flex', 'Visible (éléments alignés, dans la ligne)'], ['grid', 'Visible (en grille)'], ['inline', 'Dans le texte']],
  'position': [['static', 'Normale'], ['relative', 'Normale (repère pour son contenu)'], ['absolute', 'Libre (dans son bloc)'], ['fixed', 'Fixe à l\'écran'], ['sticky', 'Collée au défilement']],
  'justify-content': [['flex-start', 'Au début'], ['center', 'Au centre'], ['flex-end', 'À la fin'], ['space-between', 'Écartés au maximum'], ['space-around', 'Espacés'], ['space-evenly', 'Espacés régulièrement']],
  'flex': [['1', 'Prend toute la place restante'], ['0 0 auto', 'Taille de son contenu'], ['none', 'Taille fixe']],
  'flex-shrink': [['0', 'Ne rétrécit jamais'], ['1', 'Peut rétrécir']], 'flex-grow': [['0', 'Ne s\'agrandit pas'], ['1', 'Prend la place libre']],
  'appearance': [['none', 'Style de l\'appli'], ['auto', 'Style du navigateur']], '-webkit-appearance': [['none', 'Style de l\'appli'], ['auto', 'Style du navigateur']],
  'overscroll-behavior': [['auto', 'Normal'], ['contain', 'Ne fait pas défiler la page derrière']], 'resize': [['none', 'Non'], ['both', 'Oui'], ['vertical', 'En hauteur seulement'], ['horizontal', 'En largeur seulement']],
  'list-style': [['none', 'Sans puces'], ['disc', 'Points']], 'hyphens': [['none', 'Jamais'], ['auto', 'Automatique']],
  'scrollbar-width': [['auto', 'Normale'], ['thin', 'Fine'], ['none', 'Cachée']], 'font-variant-numeric': [['normal', 'Normal'], ['tabular-nums', 'Chiffres de même largeur']],
  'overflow-wrap': [['normal', 'Normal'], ['break-word', 'Couper les mots trop longs'], ['anywhere', 'Couper n\'importe où']],
  'word-wrap': [['normal', 'Normal'], ['break-word', 'Couper les mots trop longs']],
  'align-content': [['flex-start', 'En haut'], ['center', 'Au centre'], ['flex-end', 'En bas'], ['space-between', 'Écartées'], ['stretch', 'Étirées']],
  'justify-items': [['start', 'À gauche'], ['center', 'Au centre'], ['end', 'À droite'], ['stretch', 'Étirés']],
  'justify-self': [['start', 'À gauche'], ['center', 'Au centre'], ['end', 'À droite'], ['stretch', 'Étiré']],
  'line-height': [['normal', 'Normale'], ['1', 'Serrée'], ['1.5', 'Aérée'], ['2', 'Très aérée']],
  'z-index': [['auto', 'Normal'], ['1', 'Devant'], ['100', 'Tout devant'], ['-1', 'Derrière']],
  'order': [['0', 'Normal'], ['-1', 'En premier'], ['99', 'En dernier']],
  'flex-basis': [['auto', 'Automatique'], ['0', 'Zéro']],
  'top': [['auto', 'Automatique'], ['0', 'Collé']], 'right': [['auto', 'Automatique'], ['0', 'Collé']], 'bottom': [['auto', 'Automatique'], ['0', 'Collé']],
  'left': [['auto', 'Automatique'], ['0', 'Collé']], 'inset': [['0', 'Colle aux 4 bords'], ['auto', 'Automatique']],
  'border-radius': [['0', 'Carré'], ['999px', 'Pilule'], ['50%', 'Rond']],
});
AS_CHOICES.cursor = AS_CHOICES.cursor.concat([['grabbing', 'Saisie en cours'], ['ew-resize', 'Redimensionner ↔'], ['ns-resize', 'Redimensionner ↕']]);
AS_CHOICES['align-items'] = AS_CHOICES['align-items'].concat([['start', 'Début']]);
AS_CHOICES['align-self'] = AS_CHOICES['align-self'].concat([['start', 'Début']]);
AS_CHOICES['justify-content'] = AS_CHOICES['justify-content'].concat([['safe center', 'Au centre (sans couper)']]);
AS_CHOICES['aspect-ratio'] = AS_CHOICES['aspect-ratio'].concat([['1 / 1', 'Carré']]);
Object.assign(AS_PROP_LABELS, {
  'grid-row': 'Lignes occupées (grille)', 'contain': 'Optimisation (technique)', 'scrollbar-gutter': 'Place réservée à la barre de défilement',
  'border-bottom-color': 'Couleur de la bordure du bas', 'border-top-color': 'Couleur de la bordure du haut',
  'border-left-color': 'Couleur de la bordure de gauche', 'border-right-color': 'Couleur de la bordure de droite',
});
// Nom de secours (propriété sans nom dans AS_PROP_LABELS) : mots traduits, le dernier en premier, ex. « Couleur (bordure bas) ».
const AS_PROP_WORDS = { border: 'bordure', bottom: 'bas', top: 'haut', left: 'gauche', right: 'droite', color: 'couleur', width: 'largeur',
  radius: 'arrondi', gap: 'espace', row: 'lignes', column: 'colonnes', grid: 'grille', scrollbar: 'barre de défilement', gutter: 'place',
  size: 'taille', image: 'image', repeat: 'répétition', align: 'alignement', justify: 'alignement', items: 'éléments', self: '', content: 'contenu',
  text: 'texte', font: 'police', overflow: 'dépassement', min: 'minimum', max: 'maximum', style: 'style', offset: 'écart', shadow: 'ombre',
  transition: 'animation', webkit: '', moz: '', line: 'ligne', clamp: 'limite', break: 'coupure', word: 'mot', spacing: 'espacement',
  decoration: 'décoration', indent: 'retrait', height: 'hauteur', inline: 'en ligne', block: 'bloc', start: 'début', end: 'fin', area: 'zone',
  template: 'modèle', basis: 'départ', grow: 'agrandissement', shrink: 'rétrécissement', origin: 'origine', behavior: 'comportement',
  fill: 'remplissage', stroke: 'trait', mode: 'mode', blend: 'mélange', object: 'objet', fit: 'ajustement', variant: 'variante', numeric: 'chiffres',
  smoothing: 'lissage', orient: 'orientation', box: 'boîte', appearance: 'aspect', page: 'page', list: 'liste', vertical: 'vertical', index: 'plan',
  touch: 'tactile', action: 'action', user: 'utilisateur', select: 'sélection', pointer: 'souris', events: 'clics', container: 'conteneur',
  backdrop: 'arrière-plan', caret: 'curseur d\'écriture', outline: 'contour', padding: 'marge intérieure', margin: 'marge', direction: 'sens',
  wrap: 'retour à la ligne', overscroll: 'défilement en bout', scroll: 'défilement', position: 'position', type: 'type' };
function _asPropGuess(p) {
  const w = p.replace(/^-+/, '').split('-').map(x => (AS_PROP_WORDS[x] !== undefined ? AS_PROP_WORDS[x] : x)).filter(Boolean);
  if (!w.length) return p;
  const cap = x => x.charAt(0).toUpperCase() + x.slice(1);
  return w.length > 1 ? cap(w[w.length - 1]) + ' (' + w.slice(0, -1).join(' ') + ')' : cap(w[0]);
}
// Réglages techniques : rangés dans une section repliée (rarement utiles, difficiles à comprendre).
const AS_TECH_PROPS = new Set(['container-type', 'page', '-webkit-box-orient', '-webkit-font-smoothing', 'grid-template-columns', 'grid-column',
  'content', 'animation', 'touch-action', 'will-change', 'contain', 'isolation', '-webkit-appearance', 'appearance', 'overscroll-behavior',
  'box-sizing', 'scrollbar-width', '-webkit-line-clamp', 'hyphens', 'justify-items', 'justify-self', 'align-content', 'list-style', 'font',
  'inset', 'font-variant-numeric', 'pointer-events', 'user-select', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'order',
  'contain', 'scrollbar-gutter', 'grid-row', 'vertical-align', 'background-position', 'background-repeat', 'background-size']);
const AS_COLOR_NAMES = { '#ffffff': 'blanc', '#000000': 'noir' };
const AS_FILTERS = [['brightness', 'Luminosité', 0, 200, 5, 100, '%'], ['contrast', 'Contraste', 0, 200, 5, 100, '%'],
  ['saturate', 'Couleurs vives', 0, 300, 5, 100, '%'], ['grayscale', 'Noir et blanc', 0, 100, 5, 0, '%'], ['blur', 'Flou', 0, 20, 0.5, 0, 'px'],
  ['hue-rotate', 'Changer la teinte', 0, 360, 5, 0, '°']];
const AS_TRANSFORMS = [['scale', 'Taille', 50, 200, 5, 100, '%'], ['rotate', 'Rotation', -180, 180, 1, 0, '°'],
  ['tx', 'Décalage horizontal', -100, 100, 1, 0, 'px'], ['ty', 'Décalage vertical', -100, 100, 1, 0, 'px']];
const AS_ANGLES = [['180deg', '↓ De haut en bas'], ['90deg', '→ De gauche à droite'], ['135deg', '↘ En diagonale'], ['45deg', '↗ Diagonale montante'], ['0deg', '↑ De bas en haut']];
const AS_BORDER_STYLES = ['none', 'solid', 'dashed', 'dotted', 'double', 'hidden', 'groove', 'ridge', 'inset', 'outset'];
const AS_GOOGLE_FONTS = ['Roboto', 'Open Sans', 'Montserrat', 'Lato', 'Poppins', 'Inter', 'Nunito', 'Raleway', 'Oswald', 'Ubuntu', 'Quicksand',
  'Comfortaa', 'Rubik', 'Merriweather', 'Playfair Display', 'Bebas Neue', 'Lobster', 'Pacifico', 'Permanent Marker', 'Press Start 2P', 'Bangers', 'Righteous'];
// Recherche d'icônes en français : mot français → nom anglais de la bibliothèque Lucide.
const AS_ICON_FR = {
  'etoile': 'star', 'coeur': 'heart', 'fleche': 'arrow', 'dossier': 'folder', 'poubelle': 'trash', 'corbeille': 'trash', 'crayon': 'pencil', 'stylo': 'pen',
  'maison': 'house', 'accueil': 'house', 'utilisateur': 'user', 'personne': 'user', 'reglage': 'settings', 'parametre': 'settings', 'engrenage': 'cog',
  'recherche': 'search', 'loupe': 'search', 'croix': 'x', 'fermer': 'x', 'plus': 'plus', 'ajouter': 'plus', 'moins': 'minus', 'coche': 'check', 'valider': 'check',
  'oeil': 'eye', 'voir': 'eye', 'cadenas': 'lock', 'verrou': 'lock', 'image': 'image', 'photo': 'image', 'de': 'dice', 'des': 'dice', 'liste': 'list',
  'grille': 'grid', 'calendrier': 'calendar', 'horloge': 'clock', 'heure': 'clock', 'cloche': 'bell', 'etiquette': 'tag', 'lien': 'link', 'telecharger': 'download',
  'envoyer': 'send', 'partager': 'share', 'copier': 'copy', 'eclair': 'zap', 'feu': 'flame', 'flamme': 'flame', 'soleil': 'sun', 'lune': 'moon', 'couronne': 'crown',
  'trophee': 'trophy', 'coupe': 'trophy', 'drapeau': 'flag', 'livre': 'book', 'archive': 'archive', 'lecture': 'play', 'jouer': 'play', 'musique': 'music',
  'camera': 'camera', 'telephone': 'phone', 'message': 'message', 'bulle': 'message', 'mail': 'mail', 'courrier': 'mail', 'globe': 'globe', 'carte': 'map',
  'epingle': 'pin', 'tri': 'arrow-down', 'trier': 'arrow-down', 'filtre': 'filter', 'menu': 'menu', 'points': 'ellipsis', 'info': 'info', 'aide': 'circle-help',
  'attention': 'triangle-alert', 'alerte': 'triangle-alert', 'annuler': 'undo', 'refaire': 'redo', 'rafraichir': 'refresh', 'sauvegarder': 'save', 'disquette': 'save',
  'cadeau': 'gift', 'pouce': 'thumbs-up', 'sourire': 'smile', 'television': 'tv', 'tele': 'tv', 'film': 'film', 'micro': 'mic', 'volume': 'volume', 'son': 'volume',
  'deplacer': 'move', 'agrandir': 'maximize', 'reduire': 'minimize', 'zoom': 'zoom', 'carre': 'square', 'cercle': 'circle', 'triangle': 'triangle',
  'fichier': 'file', 'document': 'file', 'importer': 'import', 'exporter': 'upload', 'deconnexion': 'log-out', 'connexion': 'log-in', 'palette': 'palette',
  'couleur': 'palette', 'pinceau': 'brush', 'baguette': 'wand', 'magie': 'sparkles', 'etincelle': 'sparkles', 'cible': 'target', 'boussole': 'compass',
};

const _asLen = t => {
  const m = /^(-?\d*\.?\d+)(px|rem|em|%)?$/.exec(String(t == null ? '' : t).trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  return m[2] === 'rem' || m[2] === 'em' ? Math.round(n * 160) / 10 : n;
};
function _asSplitSpace(str) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of String(str || '')) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
// Remplace var(--x) par sa valeur actuelle (pour lire une taille ou une couleur venant d'une couleur de base).
function _asResolveVars(v) {
  const root = getComputedStyle(document.documentElement);
  let s = String(v || '');
  for (let i = 0; i < 5 && /var\(/.test(s); i++) {
    s = s.replace(/var\((--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (m, n, fb) => root.getPropertyValue(n).trim() || fb || '');
  }
  return s.trim();
}
let _asCtx2d = null;
function _asColorToRgba(str) {
  str = String(str || '').trim();
  if (!str || /var\(|currentcolor|color-mix/i.test(str)) return null;
  if (/^transparent$/i.test(str)) return { r: 0, g: 0, b: 0, a: 0 };
  if (!_asCtx2d) _asCtx2d = document.createElement('canvas').getContext('2d');
  _asCtx2d.fillStyle = '#010203';
  _asCtx2d.fillStyle = str;
  const f = String(_asCtx2d.fillStyle);
  if (f === '#010203' && !/^#010203$/i.test(str)) return null;
  let m = /^#([0-9a-f]{6})$/i.exec(f);
  if (m) { const n = parseInt(m[1], 16); return { r: n >> 16 & 255, g: n >> 8 & 255, b: n & 255, a: 1 }; }
  m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(f);
  return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] != null ? +m[4] : 1 } : null;
}
// Couleur → { base : #rrggbb | var(--x) | currentColor | transparent, alpha : 0 à 1 }.
function _asParseColor(str) {
  str = String(str || '').trim();
  const m = /^color-mix\(in srgb,\s*(.+?)\s+(\d+(?:\.\d+)?)%,\s*transparent\)$/i.exec(str);
  if (m) return { base: m[1], alpha: +m[2] / 100 };
  if (/^var\(--[\w-]+\)$/.test(str)) return { base: str, alpha: 1 };
  if (/^currentcolor$/i.test(str)) return { base: 'currentColor', alpha: 1 };
  if (/^transparent$/i.test(str)) return { base: 'transparent', alpha: 1 };
  const c = _asColorToRgba(str);
  if (c) return { base: '#' + [c.r, c.g, c.b].map(x => x.toString(16).padStart(2, '0')).join(''), alpha: c.a };
  return { base: str || '#808080', alpha: 1 };
}
function _asColorOut(base, transp) {
  const a = Math.max(0, Math.min(1, 1 - (+transp || 0) / 100));
  if (!base || base === 'transparent' || base === 'currentColor' || a >= 1) return base || '';
  if (/^#[0-9a-f]{6}$/i.test(base)) {
    const n = parseInt(base.slice(1), 16);
    return 'rgba(' + (n >> 16 & 255) + ', ' + (n >> 8 & 255) + ', ' + (n & 255) + ', ' + (+a.toFixed(2)) + ')';
  }
  return 'color-mix(in srgb, ' + base + ' ' + Math.round(a * 100) + '%, transparent)';
}
function _asColorName(v) {
  const pc = _asParseColor(v);
  const m = /^var\((--[\w-]+)\)$/.exec(pc.base);
  let n = m ? (AS_VAR_LABELS[m[1]] || 'couleur de l\'appli') : pc.base === 'transparent' ? 'transparent'
    : pc.base === 'currentColor' ? 'comme le texte' : (AS_COLOR_NAMES[pc.base] || pc.base);
  if (pc.alpha < 1) n += ' (transparente à ' + Math.round((1 - pc.alpha) * 100) + ' %)';
  return n;
}
const _asSwatch = c => '<span class="as-sw" style="background:' + _asEsc(c) + '"></span>';
let _asThemeColorsCache = null;
function _asThemeColors() {
  if (!_asThemeColorsCache) {
    _asThemeColorsCache = _asRootVars().filter(v => /^(#|rgb|hsl)/i.test(v.def) && AS_VAR_LABELS[v.name]).map(v => ['var(' + v.name + ')', AS_VAR_LABELS[v.name]]);
  }
  return _asThemeColorsCache;
}
function _asEditorFor(prop, val) {
  val = String(val || '').trim();
  if (prop.startsWith('--')) {
    if (/^(#|rgba?\(|hsla?\(|color-mix)/i.test(val)) return 'color';
    if (/^--font/.test(prop)) return 'font';
    if (prop === '--transition') return 'choice';
    if (_asLen(val) !== null) return 'length';
    return 'text';
  }
  if (/(^|-)color$/.test(prop) || prop === 'fill' || prop === 'stroke') return 'color';
  if (prop === 'background' || prop === 'background-image') return 'background';
  if (prop === 'box-shadow' || prop === 'text-shadow') return 'shadow';
  if (prop === 'filter' || prop === 'backdrop-filter') return 'filter';
  if (prop === 'transform') return 'transform';
  if (['padding', 'margin', 'border-radius', 'border-width', 'inset'].includes(prop)) return 'box';
  if (/^(border|border-(top|right|bottom|left)|outline)$/.test(prop)) return 'border';
  if (prop === 'font-family') return 'font';
  if (prop === 'opacity') return 'percent';
  if (prop === 'font-weight') return 'weight';
  if (['z-index', 'flex-grow', 'flex-shrink', 'order', 'line-height', '-webkit-line-clamp'].includes(prop)) return 'number';
  if (/^(width|height|min-width|min-height|max-width|max-height|font-size|letter-spacing|word-spacing|text-indent|gap|row-gap|column-gap|top|right|bottom|left|outline-offset|flex-basis|stroke-width|border-(top|right|bottom|left)-width|(padding|margin)-(top|right|bottom|left)|border-[a-z-]*-radius)$/.test(prop)) return 'length';
  if (AS_CHOICES[prop]) return 'choice';
  return 'text';
}
function _asIsTech(prop, val) {
  return AS_TECH_PROPS.has(prop) || (prop.startsWith('--') && !AS_VAR_LABELS[prop]) || _asEditorFor(prop, val) === 'text';
}
function _asLenRange(prop, unit) {
  if (unit === '%') return [0, 100, 1];
  if (prop === 'font-size') return [6, 72, 1];
  if (prop === 'letter-spacing' || prop === 'word-spacing') return [-3, 15, 0.5];
  if (/^(width|min-width|max-width|flex-basis)$/.test(prop)) return [0, 1200, 1];
  if (/height/.test(prop)) return [0, 1000, 1];
  if (/^(top|right|bottom|left|inset)$/.test(prop)) return [-300, 800, 1];
  if (prop === 'outline-offset') return [-10, 20, 1];
  if (/radius/.test(prop)) return [0, 60, 1];
  if (/border.*width/.test(prop)) return [0, 12, 1];
  if (prop === 'stroke-width') return [0, 4, 0.25];
  if (/^margin/.test(prop)) return [-40, 80, 1];
  return [0, 80, 1];
}
const AS_NUM_RANGES = { 'line-height': [0.8, 3, 0.05], 'z-index': [-10, 100, 1], 'flex-grow': [0, 10, 1], 'flex-shrink': [0, 10, 1], 'order': [-10, 99, 1], '-webkit-line-clamp': [1, 10, 1] };
function _asSlider(c, mn, mx, st, val, u, label) {
  val = +val;
  if (isNaN(val)) val = mn;
  mn = Math.min(mn, val);
  mx = Math.max(mx, val);
  return '<label class="as-mini">' + (label ? '<span>' + _asEsc(label) + '</span>' : '')
    + '<input type="range" data-c="' + c + '" min="' + mn + '" max="' + mx + '" step="' + st + '" value="' + val + '" data-u="' + _asEsc(u) + '">'
    + '<span class="as-n">' + val + _asEsc(u) + '</span></label>';
}
function _asChip(target, v, label, active, sw) {
  return '<button type="button" class="as-chip' + (active === v ? ' as-on' : '') + '" data-act="ctl-chip" data-target="' + target + '" data-v="' + _asEsc(v) + '">'
    + (sw ? _asSwatch(v) : '') + _asEsc(label) + '</button>';
}
const _asHidden = (c, v) => '<input type="hidden" data-c="' + c + '" value="' + _asEsc(v) + '">';
// Couleur : nuancier (« Autre »), couleurs simples, couleurs de l'appli nommées, transparence.
function _asColorCtl(target, colorStr) {
  const pc = _asParseColor(colorStr);
  const hex = /^#[0-9a-f]{6}$/i.test(pc.base) ? pc.base : (_asToHex(_asResolveVars(pc.base)) || '#808080');
  const transp = Math.round((1 - pc.alpha) * 100);
  return '<div class="as-colorctl">' + _asHidden(target, pc.base)
    + '<span data-color-helper data-target="' + target + '" data-init="' + hex + '"></span>'
    + [['transparent', 'Transparent'], ['currentColor', 'Comme le texte'], ['#ffffff', 'Blanc'], ['#000000', 'Noir']].map(([v, l]) => _asChip(target, v, l, pc.base, true)).join('')
    + '<details class="as-more"><summary>Couleurs de l\'appli</summary><div class="as-colorctl">'
    + _asThemeColors().map(([v, l]) => _asChip(target, v, l, pc.base, true)).join('') + '</div></details>'
    + _asSlider(target + '-alpha', 0, 100, 5, transp, ' %', 'Transparence') + '</div>';
}
function _asParseBorder(v) {
  v = String(v || '').trim();
  const r = { w: 0, style: 'none', color: 'currentColor' };
  if (!v || v === 'none' || v === '0') return r;
  const rest = [];
  _asSplitSpace(v).forEach(t => {
    const n = _asLen(t);
    if (n !== null) r.w = n;
    else if (AS_BORDER_STYLES.includes(t)) r.style = t;
    else if (/^(thin|medium|thick)$/.test(t)) r.w = { thin: 1, medium: 3, thick: 5 }[t];
    else rest.push(t);
  });
  if (rest.length) r.color = rest.join(' ');
  return r;
}
function _asParseShadow(v) {
  v = String(v || '').trim();
  const r = { none: !v || v === 'none', inset: false, n: [0, 2, 8, 0], color: 'rgba(0, 0, 0, 0.5)' };
  if (r.none) return r;
  const lens = [], rest = [];
  _asSplitSpace(_asSplitTop(v)[0] || '').forEach(t => {
    if (t === 'inset') r.inset = true;
    else { const n = _asLen(t); if (n !== null) lens.push(n); else rest.push(t); }
  });
  r.n = [0, 0, 0, 0];
  lens.slice(0, 4).forEach((x, i) => { r.n[i] = x; });
  if (rest.length) r.color = rest.join(' ');
  return r;
}
function _asParseFns(v) {
  const out = [], re = /([\w-]+)\(((?:[^()]|\([^()]*\))*)\)/g;
  let m;
  while ((m = re.exec(String(v || '')))) out.push({ fn: m[1], arg: m[2].trim() });
  return out;
}
function _asBoxVals(rcur) {
  const toks = _asSplitSpace(rcur).map(_asLen);
  const ok = toks.length > 0 && toks.length <= 4 && toks.every(x => x !== null);
  const t = ok ? toks : [0];
  const v = [t[0], t[1] ?? t[0], t[2] ?? t[0], t[3] ?? t[1] ?? t[0]];
  return { ok, v, linked: v.every(x => x === v[0]) };
}
function _asBgMode(v) {
  v = String(v || '').trim();
  if (!v || /^(none|transparent)$/i.test(v)) return 'none';
  if (/gradient\(/i.test(v)) return /^linear-gradient\(/i.test(v) && _asSplitTop(v).length === 1 ? 'grad' : 'raw';
  if (/url\(/i.test(v) || _asSplitTop(v).length > 1) return 'raw';
  return 'color';
}
function _asParseGrad(v) {
  const inner = v.slice(v.indexOf('(') + 1, v.lastIndexOf(')'));
  const parts = _asSplitTop(inner);
  let angle = '180deg';
  if (parts.length && /deg$|^to /.test(parts[0].trim())) {
    const a = parts.shift().trim();
    angle = { 'to bottom': '180deg', 'to right': '90deg', 'to top': '0deg', 'to left': '270deg', 'to bottom right': '135deg', 'to top right': '45deg' }[a] || a;
  }
  const strip = s => { const t = _asSplitSpace(s); while (t.length > 1 && _asLen(t[t.length - 1]) !== null) t.pop(); return t.join(' '); };
  return { angle, c1: strip(parts[0] || '#1d4ed8'), c2: strip(parts[parts.length - 1] || '#0a0e16') };
}
function _asEditorHtml(prop, ed, cur) {
  const rcur = _asResolveVars(cur);
  const kwChips = (list, active) => (list || []).map(([v, l]) => _asChip('kw', v, l, active)).join('');
  switch (ed) {
    case 'color': return _asColorCtl('color', cur);
    case 'choice': return _asHidden('kw', cur) + kwChips(_asChoicesFor(prop, ''), cur);
    case 'font': {
      const fonts = (_asCur.fonts || '').split(',').map(s => s.trim()).filter(Boolean).map(f => "'" + f + "', sans-serif").concat(AS_FONTS);
      return '<select data-c="kw"><option value="">Choisir une police…</option>'
        + fonts.map(f => '<option value="' + _asEsc(f) + '"' + (f === cur ? ' selected' : '') + ' style="font-family:' + _asEsc(f) + '">' + _asEsc(f.split(',')[0].replace(/'/g, '')) + '</option>').join('')
        + '</select>' + (_asAdvanced ? '<span class="as-hint">D\'autres polices : « Réglages généraux » › Couleurs de base et polices.</span>' : '');
    }
    case 'length': {
      const unit = prop === 'stroke-width' ? '' : /%$/.test(rcur) ? '%' : 'px';
      const n = _asLen(rcur), [mn, mx, st] = _asLenRange(prop, unit), isKw = n === null && cur !== '';
      return _asHidden('kw', isKw ? cur : '') + _asHidden('unit', unit) + _asSlider('num', mn, mx, st, n === null ? Math.max(mn, 0) : n, unit ? ' ' + unit : '')
        + kwChips(AS_CHOICES[prop], cur);
    }
    case 'percent': {
      const n = parseFloat(rcur);
      return _asHidden('kw', '') + _asSlider('num', 0, 100, 5, isNaN(n) ? 100 : Math.round(n * 100), ' %') + kwChips(AS_CHOICES[prop], cur);
    }
    case 'weight': {
      const n = parseInt(rcur, 10) || (rcur === 'bold' ? 700 : 400);
      return _asHidden('kw', '') + _asSlider('num', 100, 900, 100, n, '', 'Fin ↔ Épais') + kwChips(AS_CHOICES[prop], cur);
    }
    case 'number': {
      const [mn, mx, st] = AS_NUM_RANGES[prop] || [0, 10, 1], n = parseFloat(rcur);
      return _asHidden('kw', isNaN(n) && cur ? cur : '') + _asSlider('num', mn, mx, st, isNaN(n) ? mn : n, '') + kwChips(AS_CHOICES[prop], cur);
    }
    case 'box': {
      const b = _asBoxVals(rcur), unit = /%/.test(rcur) ? '%' : 'px', [mn, mx, st] = _asLenRange(prop, unit);
      const names = prop === 'border-radius' ? ['Haut gauche', 'Haut droit', 'Bas droit', 'Bas gauche'] : ['Haut', 'Droite', 'Bas', 'Gauche'];
      const u = ' ' + unit;
      return _asHidden('kw', b.ok ? '' : cur) + _asHidden('unit', unit)
        + '<label class="as-mini"><input type="checkbox" data-c="link"' + (b.linked ? ' checked' : '') + '> Même valeur partout</label>'
        + '<span class="as-all">' + _asSlider('all', mn, mx, st, b.v[0], u, prop === 'border-radius' ? 'Tous les coins' : 'Tous les côtés') + '</span>'
        + '<span class="as-side">' + b.v.map((x, i) => _asSlider('s' + i, mn, mx, st, x, u, names[i])).join('') + '</span>'
        + kwChips(AS_CHOICES[prop], cur);
    }
    case 'border': {
      const p = _asParseBorder(cur);
      return _asSlider('w', 0, 12, 1, p.w, ' px', 'Épaisseur') + _asHidden('style', p.style)
        + AS_CHOICES['border-style'].map(([v, l]) => _asChip('style', v, l, p.style)).join('')
        + '<div class="as-break"></div><span class="as-sub-label">Couleur</span>' + _asColorCtl('color', p.color);
    }
    case 'shadow': {
      const box = prop === 'box-shadow', p = _asParseShadow(cur);
      return _asHidden('kw', '') + '<span class="as-sub-label">Modèles</span>' + kwChips(AS_CHOICES[prop], cur) + '<div class="as-break"></div>'
        + '<label class="as-mini"><input type="checkbox" data-c="none"' + (p.none ? ' checked' : '') + '> Aucune</label>'
        + _asSlider('x', -30, 30, 1, p.n[0], ' px', 'Vers la droite') + _asSlider('y', -30, 30, 1, p.n[1], ' px', 'Vers le bas')
        + _asSlider('blur', 0, 60, 1, p.n[2], ' px', 'Flou')
        + (box ? _asSlider('spread', -20, 40, 1, p.n[3], ' px', 'Taille') + '<label class="as-mini"><input type="checkbox" data-c="inset"' + (p.inset ? ' checked' : '') + '> Vers l\'intérieur</label>' : '')
        + '<div class="as-break"></div><span class="as-sub-label">Couleur</span>' + _asColorCtl('color', p.color);
    }
    case 'filter': {
      const vals = {}, extra = [];
      AS_FILTERS.forEach(d => { vals[d[0]] = d[5]; });
      _asParseFns(cur).forEach(f => {
        const d = AS_FILTERS.find(x => x[0] === f.fn);
        let n = parseFloat(f.arg);
        if (!d || isNaN(n)) { extra.push(f.fn + '(' + f.arg + ')'); return; }
        if (d[6] === '%' && !/%/.test(f.arg)) n *= 100;
        vals[f.fn] = Math.round(n * 10) / 10;
      });
      return _asHidden('kw', '') + _asHidden('extra', extra.join(' ')) + '<span class="as-sub-label">Modèles</span>' + kwChips(AS_CHOICES[prop], cur) + '<div class="as-break"></div>'
        + AS_FILTERS.map(d => _asSlider('f-' + d[0], d[2], d[3], d[4], vals[d[0]], ' ' + d[6], d[1])).join('');
    }
    case 'transform': {
      const vals = { scale: 100, rotate: 0, tx: 0, ty: 0 }, extra = [];
      _asParseFns(cur).forEach(f => {
        const a = f.arg.split(',').map(x => x.trim());
        // Unité non gérée par les curseurs (ex. translateY(-50%)) : gardée telle quelle.
        if (/[a-z%]/i.test(f.arg.replace(/px|deg/g, ''))) { extra.push(f.fn + '(' + f.arg + ')'); return; }
        if (f.fn === 'scale') vals.scale = Math.round(parseFloat(a[0]) * 100);
        else if (f.fn === 'rotate') vals.rotate = parseFloat(a[0]);
        else if (f.fn === 'translate') { vals.tx = _asLen(a[0]) || 0; vals.ty = _asLen(a[1] || '0') || 0; }
        else if (f.fn === 'translateX') vals.tx = _asLen(a[0]) || 0;
        else if (f.fn === 'translateY') vals.ty = _asLen(a[0]) || 0;
        else extra.push(f.fn + '(' + f.arg + ')');
      });
      return _asHidden('kw', '') + _asHidden('extra', extra.join(' ')) + '<span class="as-sub-label">Modèles</span>' + kwChips(AS_CHOICES[prop], cur) + '<div class="as-break"></div>'
        + AS_TRANSFORMS.map(d => _asSlider('t-' + d[0], d[2], d[3], d[4], isNaN(vals[d[0]]) ? d[5] : vals[d[0]], ' ' + d[6], d[1])).join('');
    }
    case 'background': {
      const mode = _asBgMode(cur);
      if (mode === 'raw') return '<span class="as-hint">Fond avec une image ou plusieurs couches : seule la valeur exacte (ci-dessous) peut le modifier.</span>';
      const g = mode === 'grad' ? _asParseGrad(cur) : { angle: '180deg', c1: '#1d4ed8', c2: '#0a0e16' };
      return _asHidden('mode', mode)
        + [['color', 'Couleur unie'], ['grad', 'Dégradé'], ['none', 'Aucun fond']].map(([v, l]) => _asChip('mode', v, l, mode)).join('')
        + '<div class="as-bg-sec as-bg-color">' + _asColorCtl('color', mode === 'color' ? cur : '#1d4ed8') + '</div>'
        + '<div class="as-bg-sec as-bg-grad"><span class="as-sub-label">Couleur de départ</span>' + _asColorCtl('c1', g.c1)
        + '<span class="as-sub-label">Couleur d\'arrivée</span>' + _asColorCtl('c2', g.c2)
        + '<span class="as-sub-label">Direction</span>' + _asHidden('angle', g.angle) + AS_ANGLES.map(([v, l]) => _asChip('angle', v, l, g.angle)).join('') + '</div>';
    }
  }
  return '<span class="as-hint">Réglage technique : à ne modifier que si tu connais la valeur exacte (champ ci-dessous).</span>';
}
function _asCompose(row) {
  const ed = row.dataset.ed, prop = row.dataset.prop;
  const v = n => { const e = row.querySelector('[data-c="' + n + '"]'); return e ? (e.type === 'checkbox' ? e.checked : e.value) : ''; };
  const col = n => _asColorOut(v(n), v(n + '-alpha'));
  const kw = v('kw');
  switch (ed) {
    case 'color': return col('color');
    case 'choice': case 'font': return kw;
    case 'length': return kw || (v('num') + v('unit'));
    case 'percent': return kw || String(+v('num') / 100);
    case 'weight': case 'number': return kw || v('num');
    case 'box': {
      if (kw) return kw;
      const u = v('unit');
      return v('link') ? v('all') + u : [0, 1, 2, 3].map(i => v('s' + i) + u).join(' ');
    }
    case 'border': return v('style') === 'none' || +v('w') === 0 ? 'none' : v('w') + 'px ' + v('style') + ' ' + col('color');
    case 'shadow': {
      if (kw) return kw;
      if (v('none')) return 'none';
      const box = prop === 'box-shadow';
      return [box && v('inset') ? 'inset' : '', v('x') + 'px', v('y') + 'px', v('blur') + 'px', box ? v('spread') + 'px' : '', col('color')].filter(Boolean).join(' ');
    }
    case 'filter': {
      if (kw) return kw;
      const parts = AS_FILTERS.filter(d => +v('f-' + d[0]) !== d[5])
        .map(d => d[0] + '(' + (d[6] === '%' ? +v('f-' + d[0]) / 100 : v('f-' + d[0]) + (d[6] === '°' ? 'deg' : 'px')) + ')');
      if (v('extra')) parts.push(v('extra'));
      return parts.join(' ') || 'none';
    }
    case 'transform': {
      if (kw) return kw;
      const p = [];
      if (+v('t-scale') !== 100) p.push('scale(' + (+v('t-scale') / 100) + ')');
      if (+v('t-rotate')) p.push('rotate(' + v('t-rotate') + 'deg)');
      if (+v('t-tx') || +v('t-ty')) p.push('translate(' + v('t-tx') + 'px, ' + v('t-ty') + 'px)');
      if (v('extra')) p.push(v('extra'));
      return p.join(' ') || 'none';
    }
    case 'background': {
      const m = v('mode');
      if (m === 'none') return 'none';
      if (m === 'grad') return 'linear-gradient(' + v('angle') + ', ' + col('c1') + ', ' + col('c2') + ')';
      if (m === 'color') return col('color');
      return null;
    }
  }
  return null;
}
function _asChoiceLabel(prop, v) {
  const c = (_asChoicesFor(prop, '') || []).find(([cv]) => cv === v);
  return c ? c[1] : v;
}
// « Actuellement : … » en français (pastille de couleur, taille en px, nom du choix…).
function _asFriendly(prop, ed, v) {
  v = String(v || '').trim();
  const pre = 'Actuellement : ';
  if (!v) return pre + '—';
  const ch = (_asChoicesFor(prop, ed === 'color' ? 'color' : '') || []).find(([cv]) => cv === v);
  if (ch) return pre + _asEsc(ch[1]);
  if (ed === 'color') return pre + _asSwatch(v) + _asEsc(_asColorName(v));
  if (ed === 'length' || ed === 'box') {
    const parts = _asSplitSpace(_asResolveVars(v)).map(t => { const n = _asLen(t); return n === null ? t : (Math.round(n * 10) / 10) + (/%$/.test(t) ? ' %' : prop === 'stroke-width' ? '' : ' px'); });
    return pre + _asEsc(parts.join(' · '));
  }
  if (ed === 'percent') return pre + Math.round(parseFloat(_asResolveVars(v)) * 100) + ' %';
  if (ed === 'border') {
    const b = _asParseBorder(v);
    return pre + (b.style === 'none' || !b.w ? 'aucune' : b.w + ' px, ' + _asEsc(_asChoiceLabel('border-style', b.style).toLowerCase()) + ', ' + _asSwatch(b.color) + _asEsc(_asColorName(b.color)));
  }
  if (ed === 'shadow') return pre + (v === 'none' ? 'aucune' : 'ombre réglée');
  if (ed === 'filter') return pre + (v === 'none' ? 'aucun' : 'filtre réglé');
  if (ed === 'transform') return pre + (v === 'none' ? 'aucune' : 'transformation réglée');
  if (ed === 'background') {
    const m = _asBgMode(v);
    return pre + (m === 'none' ? 'aucun fond' : m === 'grad' ? 'dégradé' : m === 'color' ? _asSwatch(v) + _asEsc(_asColorName(v)) : 'image');
  }
  if (prop === 'transition' || prop === '--transition') {
    if (v === 'none') return pre + 'aucune';
    const m = /(\d*\.?\d+)(ms|s)\b/.exec(_asResolveVars(v));
    return pre + (m ? 'animée en ' + String(m[2] === 'ms' ? +m[1] / 1000 : +m[1]).replace('.', ',') + ' s' : 'animée');
  }
  if (prop === 'flex') {
    const t = _asSplitSpace(v);
    if (/^\d/.test(t[0] || '')) return pre + (+t[0] > 0 ? 'prend la place restante' : 'garde sa taille');
  }
  if (ed === 'font') return pre + _asEsc(v.split(',')[0].replace(/['"]/g, ''));
  return pre + _asEsc(v.length > 60 ? v.slice(0, 57) + '…' : v);
}
function _asPropRow(prop, label, kind, value, placeholder, extraBtn) {
  const cur = value !== '' ? value : placeholder;
  const ed = _asEditorFor(prop, cur);
  const rawVisible = ed === 'text' || (ed === 'background' && _asBgMode(cur) === 'raw');
  const extraCls = ed === 'box' && _asBoxVals(_asResolveVars(cur)).linked ? ' as-linked' : '';
  return '<div class="as-prop' + (value !== '' ? ' as-set' : '') + extraCls + '" data-prop="' + _asEsc(prop) + '" data-ed="' + ed + '"'
    + (ed === 'background' ? ' data-mode="' + _asBgMode(cur) + '"' : '') + '>'
    + '<div class="as-prop-head"><span class="as-pl">' + _asEsc(label) + (_asTech && !prop.startsWith('--') && label.indexOf(prop) < 0 ? ' <code>' + _asEsc(prop) + '</code>' : '') + '</span>'
    + '<span class="as-cur">' + _asFriendly(prop, ed, cur) + '</span>'
    + '<button type="button" data-act="clr" class="as-clr">↺ Origine</button>' + (extraBtn || '')
    + (_asTech && !rawVisible ? '<button type="button" data-act="raw">Valeur exacte</button>' : '') + '</div>'
    + '<div class="as-ctl">' + _asEditorHtml(prop, ed, cur) + '</div>'
    + '<input type="text" data-pv class="as-raw' + (rawVisible ? '' : ' hidden') + '" value="' + _asEsc(value) + '" placeholder="' + _asEsc(placeholder) + '" spellcheck="false">'
    + '</div>';
}
// Un contrôle a bougé : recompose la valeur et l'applique (aperçu pendant le glissement, enregistrement au relâchement).
function _asCtlChanged(row, commit, c) {
  const ed = row.dataset.ed, q = n => row.querySelector('[data-c="' + n + '"]');
  const kw = q('kw');
  if (kw && c && c !== 'kw' && c !== 'mode') kw.value = '';
  if (ed === 'shadow' && c && c !== 'none' && c !== 'kw') { const nn = q('none'); if (nn) nn.checked = false; }
  if (ed === 'box') {
    if (c === 'all') [0, 1, 2, 3].forEach(i => { q('s' + i).value = q('all').value; });
    if (c === 'link') {
      row.classList.toggle('as-linked', q('link').checked);
      if (q('link').checked) { q('all').value = q('s0').value; [1, 2, 3].forEach(i => { q('s' + i).value = q('s0').value; }); }
    }
  }
  if (c === 'mode') row.dataset.mode = q('mode').value;
  row.querySelectorAll('input[type="range"][data-u]').forEach(r => { const s = r.nextElementSibling; if (s) s.textContent = r.value + r.dataset.u; });
  const val = _asCompose(row);
  if (val === null) return;
  row.querySelector('[data-pv]').value = val;
  _asSetField(row, val);
  row.classList.toggle('as-set', val !== '');
  row.querySelectorAll('[data-act="ctl-chip"]').forEach(ch => { const h = q(ch.dataset.target); ch.classList.toggle('as-on', !!h && h.value === ch.dataset.v); });
  row.querySelectorAll('.color-picker-field[data-target]').forEach(pk => {
    const h = q(pk.dataset.target), hx = h && (_asToHex(h.value) || _asToHex(_asResolveVars(h.value)));
    if (hx && pk.value !== hx) pk.value = hx;
  });
  const curEl = row.querySelector('.as-cur');
  if (curEl) curEl.innerHTML = _asFriendly(row.dataset.prop, ed, val);
  if (commit) { _asCommit(); _asVerifyInsp(row); } else _asApply();
}
function _asMountColorPickers(root) {
  root.querySelectorAll('[data-color-helper]').forEach(slot => {
    const row = slot.closest('[data-ed]'), target = slot.dataset.target;
    const picker = buildColorPicker(slot.dataset.init || '#808080');
    picker.dataset.target = target;
    slot.replaceWith(picker);
    if (!row) return;
    const sync = commit => { const h = row.querySelector('[data-c="' + target + '"]'); if (h) h.value = picker.value; _asCtlChanged(row, commit, target); };
    picker.addEventListener('input', () => sync(false));
    picker.addEventListener('change', () => sync(true));
  });
}

// ── Panneau ──
function _asPanelOpen() { return !!(_asPanel && !_asPanel.classList.contains('hidden')); }
function _asUpdateUndoBtn() {
  const b = _asPanel && _asPanel.querySelector('[data-act="undo"]');
  if (!b) return;
  b.textContent = '↶ Annuler (' + _asUndo.length + ')';
  b.disabled = !_asUndo.length;
  const m = _asPanel.querySelector('[data-tab="mine"]');
  if (m) m.textContent = 'Mes modifications (' + _asModCount() + ')';
}
function _asSavePos() {
  const r = _asPanel.getBoundingClientRect();
  try { localStorage.setItem('lmAsPanelPos', JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height })); } catch (e) {}
}
function _asBuildPanel() {
  const p = document.createElement('div');
  p.id = 'as-panel';
  p.className = 'hidden';
  p.innerHTML = '<div class="as-head"><span class="as-title">Réglages d\'affichage — visibles par toi seul</span>'
    + '<button type="button" class="as-close" data-act="close" title="Fermer">✕</button></div>'
    + '<div class="as-tabs"></div><div class="as-bar"></div><div class="as-body"></div>';
  // Hors de <body> : un réglage sur body (opacité, cacher…) ne peut pas rendre le panneau inutilisable.
  document.documentElement.appendChild(p);
  let pos = null;
  try { pos = JSON.parse(localStorage.getItem('lmAsPanelPos') || 'null'); } catch (e) {}
  const w = Math.min((pos && pos.w) || 520, window.innerWidth - 20);
  const h = Math.min((pos && pos.h) || window.innerHeight - 40, window.innerHeight - 20);
  const x = pos ? pos.x : window.innerWidth - w - 20, y = pos ? pos.y : 20;
  Object.assign(p.style, {
    width: w + 'px', height: h + 'px',
    left: Math.max(0, Math.min(x, window.innerWidth - 80)) + 'px',
    top: Math.max(0, Math.min(y, window.innerHeight - 40)) + 'px',
  });
  // Déplacement par la barre de titre.
  const head = p.querySelector('.as-head');
  head.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    const r = p.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = ev => {
      p.style.left = Math.max(0, Math.min(ev.clientX - dx, window.innerWidth - 80)) + 'px';
      p.style.top = Math.max(0, Math.min(ev.clientY - dy, window.innerHeight - 40)) + 'px';
    };
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); _asSavePos(); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
  });
  // Redimensionnement (coin bas droit, CSS resize) mémorisé.
  p.addEventListener('mouseup', () => { if (_asPanelOpen()) _asSavePos(); });
  // Le panneau n'agit jamais sur l'appli (raccourcis clavier, désélections, menus…).
  ['mousedown', 'pointerdown', 'click', 'dblclick', 'contextmenu', 'keydown', 'keyup', 'wheel'].forEach(t => p.addEventListener(t, e => e.stopPropagation()));
  p.addEventListener('click', _asOnClick);
  p.addEventListener('input', e => _asOnField(e, false));
  p.addEventListener('change', e => _asOnField(e, true));
  p.addEventListener('mouseover', e => {
    const f = e.target.closest('[data-flash]');
    _asFlash(f ? f.dataset.flash : null);
  });
  p.addEventListener('mouseleave', () => _asFlash(null));
  return p;
}
function openAppStylePanel() {
  if (!isAdmin()) return;
  if (!_asPanel) _asPanel = _asBuildPanel();
  _asPanel.classList.remove('hidden');
  _asListenSetups(true);
  _asRender();
}
function _asClosePanel() {
  if (!_asPanelOpen()) return;
  const ae = document.activeElement;
  if (ae && _asPanel.contains(ae)) ae.blur(); // valide le champ en cours (événement change)
  _asStopPick();
  _asFlash(null);
  _asFlushSession();
  _asListenSetups(false);
  _asPanel.classList.add('hidden');
}

function _asRender() {
  if (!_asPanelOpen()) return;
  const p = _asPanel;
  // Interface UNIQUE (demandé 2026-12-02 : plus de mode simple / mode avancé, trop confus) : 3 onglets. Icônes
  // (remplacer un dessin) n'apparaît que quand on y va depuis « Changer le dessin de cette icône ».
  const tabs = [['simple', 'Réglages'], ['mine', 'Mes modifications'], ['setups', 'Setups']];
  if (_asTab === 'icons') tabs.push(['icons', 'Icônes']);
  if (!tabs.some(([k]) => k === _asTab)) _asTab = 'simple';
  p.querySelector('.as-tabs').innerHTML = tabs.map(([k, l]) => '<button type="button" data-act="tab" data-tab="' + k + '" class="' + (_asTab === k ? 'as-on' : '') + '">' + l + '</button>').join('');
  p.querySelector('.as-bar').innerHTML = '<button type="button" data-act="undo"></button>'
    + '<span class="as-temp">Réglages temporaires : enregistre un setup (onglet Setups) pour les garder.</span>'
    + '<label><input type="checkbox" data-f="preview"' + (_asPreviewOff ? ' checked' : '') + '> Voir l\'appli d\'origine (sans tes réglages)</label>'
    + '<span class="as-msg">' + _asEsc(_asMsgText) + '</span>';
  _asUpdateUndoBtn();
  const body = p.querySelector('.as-body');
  const scroll = body.scrollTop;
  const r = { simple: _asRenderSimple, mine: _asRenderMine, inspect: _asRenderInspect, general: _asRenderGeneral, browse: _asRenderBrowse, rules: _asRenderRules,
    icons: _asRenderIcons, vars: _asRenderVars, css: _asRenderCss, setups: _asRenderSetups }[_asTab] || _asRenderSimple;
  body.innerHTML = r();
  _asMountColorPickers(body);
  body.scrollTop = scroll;
}

// Liste « + Ajouter un réglage » des onglets avancés : l'essentiel seulement ; la liste complète (AS_ADDABLE, 100+
// propriétés) uniquement avec « Détails techniques » (demandé 2026-12-02).
const AS_ADD_ESSENTIAL = ['background', 'color', 'opacity', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-align', 'text-decoration',
  'text-transform', 'border', 'border-radius', 'box-shadow', 'width', 'height', 'padding', 'margin', 'gap', 'filter', 'display'];
const _asAddPropRow = () => '<div class="as-row"><select data-f="addprop"><option value="">+ Ajouter un réglage…</option>'
  + (_asTech ? AS_ADDABLE : AS_ADD_ESSENTIAL).map(p => '<option value="' + p + '">' + _asEsc(_asPropLabel(p)) + (_asTech && AS_PROP_LABELS[p] ? ' (' + p + ')' : '') + '</option>').join('')
  + '</select></div>';

// Bloc d'une règle de style.css (Tout le CSS, Choisir dans la page) : en-tête + éditeur si dépliée.
function _asXBlock(en) {
  const ed = _asCur.edits[en.id], nb = ed ? Object.keys(ed.props).length : 0, open = _asXOpen === en.id;
  const info = _asSrcInfo(en), where = info ? [info.section, info.sub].filter(Boolean).join(' › ') : '';
  let h = '<div class="as-rule' + (open ? ' as-open' : '') + '" data-eid="' + en.id + '">'
    + '<div class="as-rule-head" data-act="xtoggle" data-flash="' + _asEsc(en.sel) + '">'
    + _asScopeBadge(en) + '<span class="as-rule-name">' + (open ? '▾ ' : '▸ ') + _asEsc(_asRuleTitle(en)) + '</span>'
    + (nb ? '<span class="as-mod">' + nb + ' modif.</span>' : '')
    + '<button type="button" data-act="xshow">Montrer</button></div>'
    + '<div class="as-what">Règle : ' + _asEsc([...new Set(_asParseDecls(en.orig).map(d => _asPropLabel(d.p).replace(/ \(.*$/, '')))].join(', ') || '(vide)') + '</div>'
    + (where || _asTech ? '<div class="as-sub">' + (where ? 'Partie de l\'appli : ' + _asEsc(where) : '')
      + (_asTech ? ' · <code>' + _asEsc(en.sel) + '</code>' + (en.media ? ' · @' + _asEsc(en.media) : '') : '') + '</div>' : '');
  if (open) {
    const decls = _asParseDecls(en.orig), props = ed ? ed.props : {};
    h += '<div class="as-ed">' + _asExplain(info) + '<div class="as-hint">Chaque réglage montre sa valeur actuelle ; « ↺ Origine » le remet comme au départ.</div>';
    const lbl = p => AS_PROP_LABELS[p] || (p.startsWith('--') ? AS_VAR_LABELS[p] || 'Valeur interne' : _asPropGuess(p));
    const added = Object.keys(props).concat(_asPending['e:' + en.id] || []).filter((k, i, a) => a.indexOf(k) === i && !decls.some(d => d.p === k));
    const rows = decls.map(d => ({ p: d.p, v: props[d.p] || '', ph: d.v })).concat(added.map(k => ({ p: k, v: props[k] || '', ph: '' })));
    const tech = rows.filter(r => _asIsTech(r.p, r.v || r.ph)), easy = rows.filter(r => !tech.includes(r));
    easy.forEach(r => { h += _asPropRow(r.p, lbl(r.p), '', r.v, r.ph); });
    if (tech.length) {
      h += '<details class="as-more as-tech"' + (tech.some(r => r.v) ? ' open' : '') + '><summary>Réglages techniques (' + tech.length + ') — rarement utiles</summary>'
        + tech.map(r => _asPropRow(r.p, lbl(r.p), '', r.v, r.ph)).join('') + '</details>';
    }
    h += '<div class="as-grp">Ajouter un réglage à cette règle</div>' + _asAddPropRow()
      + (nb ? '<div class="as-row"><button type="button" data-act="xreset" class="as-danger">Remettre cette règle d\'origine</button></div>' : '')
      + '</div>';
  }
  return h + '</div>';
}
function _asRenderRules() {
  let h = '<div class="as-hint">Réglage forcé = une valeur imposée dans tous les états (survol, cochée…), soit à un groupe '
    + '(' + AS_BADGE_GEN + ', ex. tous les boutons), soit à un élément précis (' + AS_BADGE_SPE + ', créé depuis « Réglages »).</div>'
    + '<div class="as-row"><select data-f="catalog"><option value="">+ Ajouter un groupe courant…</option>'
    + AS_CATALOG.map(([g, items]) => '<optgroup label="' + _asEsc(g) + '">' + items.map(([l, s]) => '<option value="' + _asEsc(s) + '">' + _asEsc(l) + '</option>').join('') + '</optgroup>').join('')
    + '</select>' + (_asTech ? '<button type="button" data-act="add-sel">+ Sélecteur CSS</button>' : '') + '</div>';
  const rules = _asSortedRules(_asCur);
  h += '<div class="as-grp">Tes réglages forcés (' + rules.length + ')</div>';
  if (!rules.length) h += '<div class="as-hint">Aucun pour l\'instant.</div>';
  rules.forEach((r, i) => {
    const n = _asCount(r.sel), open = _asOpenRuleId === r.id, nb = Object.keys(r.props).length;
    h += '<div class="as-rule' + (open ? ' as-open' : '') + '" data-rid="' + r.id + '">'
      + '<div class="as-rule-head" data-act="toggle" data-flash="' + _asEsc(r.sel) + '">'
      + (_asSelGeneral(r.sel) ? AS_BADGE_GEN : AS_BADGE_SPE)
      + '<span class="as-rule-name">' + (open ? '▾ ' : '▸ ') + _asEsc(r.label || r.sel || '(sans sélecteur)') + '</span>'
      + '<span class="as-n">' + (n < 0 ? 'sélecteur invalide' : n + ' élém.') + ' · ' + nb + ' réglage' + (nb > 1 ? 's' : '') + '</span>'
      + '<button type="button" data-act="up"' + (i ? '' : ' disabled') + '>↑</button>'
      + '<button type="button" data-act="down"' + (i < rules.length - 1 ? '' : ' disabled') + '>↓</button>'
      + '<button type="button" data-act="del-rule" class="as-danger">Supprimer</button></div>';
    if (open) {
      h += '<div class="as-ed">'
        + '<label class="as-line"><span>Nom</span><input type="text" data-rf="label" value="' + _asEsc(r.label) + '" placeholder="(facultatif)"></label>'
        + (!_asTech ? '' : '<label class="as-line"><span>Sélecteur</span><input type="text" data-rf="sel" value="' + _asEsc(r.sel) + '" spellcheck="false" placeholder="ex. .btn-path, button:hover"></label>')
        + '<label class="as-check"><input type="checkbox" data-rf="deep"' + (r.deep ? ' checked' : '') + '> Appliquer aussi la couleur du texte à tout ce qu\'il contient (utile pour les boutons)</label>'
        + '<div class="as-hint">Chaque réglage montre sa valeur actuelle ; « ↺ Origine » le remet comme au départ.</div>';
      AS_PROPS.forEach(([g, props]) => {
        h += '<div class="as-grp">' + _asEsc(g) + '</div>';
        props.forEach(([prop, label, kind]) => { h += _asPropRow(prop, label, kind, r.props[prop] || '', _asComputed(r.sel, prop)); });
      });
      h += '<div class="as-grp">Autres réglages</div>';
      Object.keys(r.props).concat(_asPending['r:' + r.id] || []).filter((k, i, a) => a.indexOf(k) === i && !AS_KNOWN_PROPS.includes(k))
        .forEach(k => { h += _asPropRow(k, _asPropLabel(k), _asKindOfProp(k, r.props[k]), r.props[k] || '', _asComputed(r.sel, k)); });
      h += _asAddPropRow() + '</div>';
    }
    h += '</div>';
  });
  return h;
}
let _asXSec = '';
let _asXScope = 'all';
function _asRenderBrowse() {
  _asLoadSource();
  const secs = [...new Set(_asIndexRules().map(_asSecOf))];
  return '<div class="as-hint">Toutes les règles de l\'appli, rangées par partie. Choisis une partie (ou cherche un mot), déplie une règle '
    + 'et règle-la. Survole une règle : ce qu\'elle touche s\'entoure de pointillés roses ; « Montrer » fait défiler jusqu\'à l\'élément. '
    + 'Ici, la règle elle-même est modifiée : les autres états (survol, cochée…) gardent leur logique.</div>'
    + '<div class="as-row"><select data-f="xsec"><option value="">Choisir une partie de l\'appli…</option>'
    + secs.map(s => '<option value="' + _asEsc(s) + '"' + (s === _asXSec ? ' selected' : '') + '>' + _asEsc(s) + '</option>').join('') + '</select></div>'
    + '<div class="as-row"><input type="text" data-f="xsearch" value="' + _asEsc(_asXQuery) + '" placeholder="…ou chercher un mot (case, cochée, bouton, tier, menu…)" spellcheck="false"></div>'
    + '<div class="as-chips as-chips-free">' + [['all', 'Tout'], ['general', 'Seulement GÉNÉRAL'], ['specific', 'Seulement PRÉCIS']]
      .map(([v, l]) => '<button type="button" data-act="xscope" data-v="' + v + '" class="as-chip' + (_asXScope === v ? ' as-on' : '') + '">' + l + '</button>').join('') + '</div>'
    + '<label class="as-check"><input type="checkbox" data-f="xmod"' + (_asXModOnly ? ' checked' : '') + '> Seulement ce que j\'ai déjà modifié</label>'
    + '<div class="as-xres">' + _asRenderAllResults() + '</div>';
}
function _asRenderAllResults() {
  const idx = _asIndexRules(), q = _searchNorm(_asXQuery.trim());
  let h = '';
  // Modifications dont la règle n'existe plus (style.css changé depuis) : supprimables.
  const orphans = Object.keys(_asCur.edits).filter(id => !_asRuleById(id));
  orphans.forEach(id => {
    const e = _asCur.edits[id];
    h += '<div class="as-setup" data-oid="' + id + '"><span class="as-setup-name">Introuvable : <code>' + _asEsc(e.sel) + '</code></span>'
      + '<button type="button" data-act="xdel-orphan" class="as-danger">Supprimer</button></div>';
  });
  if (!_asXSec && !q && !_asXModOnly && _asXScope === 'all') return h + '<div class="as-hint">Choisis une partie de l\'appli dans la liste ci-dessus, ou tape un mot.</div>';
  const list = idx.filter(en => (!_asXModOnly || _asCur.edits[en.id]) && (!_asXSec || _asSecOf(en) === _asXSec)
    && (_asXScope === 'all' || _asScope(en) === _asXScope)
    && (!q || _searchNorm(_asRuleTitle(en) + ' ' + _asSecOf(en) + ' ' + en.sel + ' ' + en.media + ' ' + en.orig).includes(q)));
  let shown = list.slice(0, AS_X_LIMIT);
  const open = _asXOpen && list.find(en => en.id === _asXOpen);
  if (open && !shown.includes(open)) shown = [open].concat(shown);
  h += shown.map(_asXBlock).join('');
  if (!list.length) h += '<div class="as-hint">Aucune règle trouvée.</div>';
  else if (list.length > AS_X_LIMIT) h += '<div class="as-hint">' + (list.length - AS_X_LIMIT) + ' autres règles : affine la recherche.</div>';
  return h;
}
function _asRefreshAllResults() {
  const box = _asPanel && _asPanel.querySelector('.as-xres');
  if (!box) return;
  box.innerHTML = _asRenderAllResults();
  _asMountColorPickers(box);
}
function _asRenderIcons() {
  _asLoadIconNames();
  const map = _asCur.icons;
  const hasLucide = !!(window.lucide && lucide.icons);
  let h = '<div class="as-hint">Remplace le dessin d\'une icône partout dans l\'appli : « Galerie » sur une ligne, puis clic sur une icône de la galerie. '
    + (_asAdvanced ? 'Couleur, taille, épaisseur : bouton « Style ».' : 'Couleur, taille, épaisseur : onglet « Réglages », puis clic sur l\'icône dans l\'appli.') + '</div>';
  if (!hasLucide) return h + '<div class="as-hint">Bibliothèque Lucide indisponible.</div>';
  const names = [...new Set((_asIconNames || []).concat(Object.keys(map)))].sort();
  const uq = _asIconUsedQuery.trim().toLowerCase();
  h += '<div class="as-row"><input type="text" data-f="iused" value="' + _asEsc(_asIconUsedQuery) + '" placeholder="Filtrer les icônes de l\'appli…" spellcheck="false"></div>'
    + '<div class="as-icon-list">';
  if (!_asIconNames || (!_asIconNames.length && !names.length)) h += '<div class="as-hint">Recherche des icônes utilisées…</div>';
  names.filter(n => !uq || n.includes(uq) || (map[n] || '').toLowerCase().includes(uq)).forEach(n => {
    const rep = map[n] || '';
    h += '<div class="as-icon-row' + (rep ? ' as-set' : '') + (_asIconTarget === n ? ' as-target' : '') + '" data-icon="' + _asEsc(n) + '" data-flash="svg[data-lucide=&quot;' + _asEsc(n) + '&quot;]">'
      + _asIconSvg(n) + '<span class="as-icon-name">' + _asEsc(n) + '</span><span>→</span>' + (rep ? _asIconSvg(rep) : '<span class="as-ico"></span>')
      + (_asTech ? '<input type="text" data-iconrep value="' + _asEsc(rep) + '" placeholder="remplacer par…" spellcheck="false">' : '<span class="as-flex1"></span>')
      + '<button type="button" data-act="icon-target">Galerie</button>'
      + (_asAdvanced ? '<button type="button" data-act="icon-style">Style</button>' : '')
      + '<button type="button" data-act="icon-clr" title="Icône d\'origine">✕</button></div>';
  });
  h += '</div><div class="as-grp">Galerie Lucide — '
    + (_asIconTarget ? 'clic = remplacer « ' + _asEsc(_asIconTarget) + ' »' : 'clique d\'abord « Galerie » sur une ligne') + '</div>'
    + '<div class="as-row"><input type="text" data-f="igal" value="' + _asEsc(_asIconGalQuery) + '" placeholder="Rechercher une icône (étoile, cœur, flèche, dossier…)" spellcheck="false"></div>'
    + '<div class="as-igal">' + _asRenderGallery() + '</div>';
  return h;
}
function _asRenderGallery() {
  const q = _searchNorm(_asIconGalQuery.trim()).replace(/[-_\s]+/g, '');
  const en = q ? Object.keys(AS_ICON_FR).filter(k => k.startsWith(q) || (q.length >= 3 && q.startsWith(k))).map(k => AS_ICON_FR[k].replace(/-/g, '')) : [];
  const keys = Object.keys(lucide.icons).filter(k => { const lk = k.toLowerCase(); return !q || lk.includes(q) || en.some(e => lk.includes(e)); });
  return keys.slice(0, AS_GAL_LIMIT).map(k => '<button type="button" class="as-gal-btn" data-act="icon-pick" data-key="' + _asEsc(k) + '" title="' + _asEsc(k) + '">' + _asIconSvg(k) + '</button>').join('')
    + (keys.length > AS_GAL_LIMIT ? '<div class="as-hint">' + (keys.length - AS_GAL_LIMIT) + ' autres : affine la recherche.</div>' : '');
}
function _asRootVars() {
  const out = [];
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === 'lm-app-style') continue;
    let rules;
    try { rules = sh.cssRules; } catch (e) { continue; }
    for (const r of rules) {
      if (r.selectorText !== ':root') continue;
      for (let i = 0; i < r.style.length; i++) {
        const n = r.style[i];
        if (n.startsWith('--') && !out.some(o => o.name === n)) out.push({ name: n, def: r.style.getPropertyValue(n).trim() });
      }
    }
  }
  return out;
}
function _asRenderVars() {
  let h = '<div class="as-hint">Couleurs de base utilisées partout dans l\'appli. Les autres se trouvent dans « Parcourir l\'appli ».</div>'
    + '<div class="as-grp">Polices supplémentaires</div>'
    + '<div class="as-hint">Clique une police pour l\'ajouter (ou la retirer) : elle apparaît ensuite dans tous les choix « Police ».</div>'
    + '<div class="as-colorctl">' + AS_GOOGLE_FONTS.map(f => '<button type="button" class="as-chip' + ((_asCur.fonts || '').split(',').map(x => x.trim()).includes(f) ? ' as-on' : '')
      + '" data-act="gfont" data-v="' + _asEsc(f) + '">' + _asEsc(f) + '</button>').join('') + '</div>'
    + (_asTech ? '<label class="as-line"><span>Autres polices Google</span><input type="text" data-f="fonts" value="' + _asEsc(_asCur.fonts) + '" placeholder="ex. Roboto, Lobster" spellcheck="false"></label>' : '')
    + '<div class="as-grp">Couleurs et valeurs de base</div>';
  const root = getComputedStyle(document.documentElement);
  _asRootVars().forEach(v => {
    const isColor = /^(#|rgb|hsl)/i.test(v.def);
    // Valeur d'origine en gris : celle du thème de couleur actif (calculée), sauf si déjà réglée (alors celle de style.css).
    const placeholder = _asCur.vars[v.name] ? v.def : root.getPropertyValue(v.name).trim();
    h += '<div class="as-var" data-var="' + _asEsc(v.name) + '">'
      + _asPropRow(v.name, AS_VAR_LABELS[v.name] || v.name, isColor ? 'color' : /^--font/.test(v.name) ? 'font' : _asKindFor(v.name, v.def), _asCur.vars[v.name] || '', placeholder)
      + '</div>';
  });
  return h;
}
function _asRenderCss() {
  return '<div class="as-hint">CSS écrit à la main, appliqué en dernier (visible par toi seul). Validé quand tu cliques en dehors du champ. '
    + 'Attention : contrairement aux autres onglets, il peut aussi modifier ce panneau.</div>'
    + '<textarea data-f="css" spellcheck="false" placeholder=".btn-path { color: red !important; }">' + _asEsc(_asCur.css) + '</textarea>';
}
function _asFmtDate(t) {
  if (!t) return '';
  const d = new Date(t);
  return d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function _asRenderSetups() {
  let h = '<div class="as-row"><input type="text" data-new="setup" placeholder="Nom du setup" maxlength="60">'
    + '<button type="button" data-act="save-setup">Enregistrer l\'état actuel</button></div>';
  const ids = Object.keys(_asSetups).sort((a, b) => (_asSetups[b].savedAt || 0) - (_asSetups[a].savedAt || 0));
  if (!ids.length) h += '<div class="as-hint">Aucun setup enregistré.</div>';
  ids.forEach(id => {
    const s = _asSetups[id];
    h += '<div class="as-setup" data-sid="' + _asEsc(id) + '"><span class="as-setup-name">' + _asEsc(s.name || '(sans nom)') + '</span>'
      + '<span class="as-n">' + _asFmtDate(s.savedAt) + '</span>'
      + '<button type="button" data-act="load-setup">Charger</button>'
      + '<button type="button" data-act="over-setup">Écraser</button>'
      + '<button type="button" data-act="del-setup" class="as-danger">Supprimer</button></div>';
  });
  const sess = _asSortedSessions().filter(id => !_asIsEmptyState(_asSessions[id].data));
  if (sess.length || (_asAutoBackup && _asAutoBackup.data)) h += '<div class="as-grp">Sauvegarde automatique</div>';
  sess.forEach(id => {
    const cur = id === _asSessionId;
    h += '<div class="as-setup" data-sid="~' + _asEsc(id) + '"><span class="as-setup-name">'
      + (cur ? 'Session en cours (sauvegardée à chaque modif)' : 'Session précédente (réglages au moment de la fermeture)') + '</span>'
      + '<span class="as-n">' + _asFmtDate(_asSessions[id].savedAt) + '</span>'
      + (cur ? '' : '<button type="button" data-act="load-setup">Charger</button>')
      + '<button type="button" data-act="del-setup" class="as-danger">Supprimer</button></div>';
  });
  if (_asAutoBackup && _asAutoBackup.data) {
    h += '<div class="as-setup" data-sid="__auto__"><span class="as-setup-name">État avant le dernier chargement / réinitialisation</span>'
      + '<span class="as-n">' + _asFmtDate(_asAutoBackup.savedAt) + '</span><button type="button" data-act="load-setup">Charger</button>'
      + '<button type="button" data-act="del-setup" class="as-danger">Supprimer</button></div>';
  }
  h += '<div class="as-grp">Retour à l\'origine</div>'
    + '<div class="as-row"><button type="button" data-act="reset-all" class="as-danger">Tout réinitialiser (apparence d\'origine)</button></div>'
    + '<div class="as-grp">Rendre un setup définitif</div>'
    + '<div class="as-hint">Demande à Claude « intègre le setup &lt;nom&gt; » : il l\'écrit dans le CSS d\'origine, pour tout le monde. '
    + 'Après le push et le déploiement, tout le monde le voit, toi compris, même sans ouvrir ce panneau.</div>'
    + '<div class="as-hint">Charger un setup ou tout réinitialiser enregistre d\'abord l\'état actuel dans la sauvegarde automatique. Le bouton « Annuler » permet aussi de revenir en arrière étape par étape.</div>';
  return h;
}
// Onglet « Mes modifications » (demandé 2026-12-02) : TOUT ce qui a été changé, chaque réglage avec un ✕ (immédiat,
// « Annuler » pour revenir) — réglages forcés, règles de l'appli modifiées, couleurs de base, icônes, CSS libre.
function _asModCount() {
  const nProps = o => Object.values(o).reduce((n, x) => n + Object.keys(x.props || {}).length, 0);
  return nProps(_asCur.rules) + nProps(_asCur.edits) + Object.keys(_asCur.vars).length + Object.keys(_asCur.icons).length
    + (_asCur.css.trim() ? 1 : 0) + (_asCur.fonts.trim() ? 1 : 0);
}
function _asRenderMine() {
  const line = (prop, v) => '<div class="as-setup" data-mprop="' + _asEsc(prop) + '"><span class="as-setup-name">' + _asEsc(_asPropLabel(prop)) + ' : '
    + _asFriendly(prop, _asEditorFor(prop, v), v).replace(/^Actuellement : /, '') + '</span>'
    + '<button type="button" data-act="mine-del" class="as-danger" title="Enlever ce réglage">✕</button></div>';
  const head = (name, extra, showAct) => '<div class="as-rule-head"><span class="as-rule-name">' + _asEsc(name) + '</span>' + extra
    + '<button type="button" data-act="' + showAct + '">Montrer</button>'
    + '<button type="button" data-act="mine-del-all" class="as-danger">Tout enlever</button></div>';
  let h = '<div class="as-hint">Tout ce que tu as changé. ✕ enlève un réglage tout de suite (le bouton « Annuler » en haut permet de revenir en arrière). '
    + 'Survole un bloc : les éléments concernés s\'entourent de pointillés roses.</div>';
  if (!_asModCount() && !Object.keys(_asCur.rules).length) return h + '<div class="as-hint">Aucune modification pour l\'instant.</div>';
  const rules = _asSortedRules(_asCur);
  if (rules.length) h += '<div class="as-grp">Réglages sur des éléments (' + rules.length + ')</div>';
  rules.forEach(r => {
    const n = _asCount(_asQuerySel(r.sel)), props = Object.keys(r.props);
    h += '<div class="as-rule" data-rid="' + r.id + '" data-flash="' + _asEsc(r.sel) + '">'
      + head(r.label || r.sel || '(sans nom)', '<span class="as-n">' + (n < 0 ? 'introuvable' : n + ' élém. à l\'écran') + '</span>', 'mine-show')
      + (props.length ? props.filter(p => !(r.props['text-align'] && (p === 'justify-content' || p === 'align-items'))) // posés avec l'alignement
        .map(p => line(p, r.props[p])).join('') : '<div class="as-hint">Aucun réglage.</div>') + '</div>';
  });
  const eids = Object.keys(_asCur.edits);
  if (eids.length) h += '<div class="as-grp">Règles de l\'appli modifiées (' + eids.length + ')</div>';
  eids.forEach(id => {
    const e = _asCur.edits[id], en = _asRuleById(id);
    h += '<div class="as-rule" data-eid="' + id + '"' + (en ? ' data-flash="' + _asEsc(en.sel) + '"' : '') + '>'
      + head(en ? _asRuleTitle(en) : 'Règle qui n\'existe plus dans l\'appli', '', 'xshow')
      + Object.keys(e.props).map(p => line(p, e.props[p])).join('') + '</div>';
  });
  const vars = Object.keys(_asCur.vars);
  if (vars.length) h += '<div class="as-grp">Couleurs et valeurs de base (' + vars.length + ')</div>';
  vars.forEach(k => {
    const v = _asCur.vars[k];
    h += '<div class="as-setup" data-var="' + _asEsc(k) + '"><span class="as-setup-name">' + _asEsc(AS_VAR_LABELS[k] || k) + ' : '
      + _asFriendly(k, _asEditorFor(k, v), v).replace(/^Actuellement : /, '') + '</span>'
      + '<button type="button" data-act="mine-del-all" class="as-danger" title="Enlever ce réglage">✕</button></div>';
  });
  const icons = Object.keys(_asCur.icons);
  if (icons.length) h += '<div class="as-grp">Icônes remplacées (' + icons.length + ')</div>';
  icons.forEach(k => {
    h += '<div class="as-setup" data-icon="' + _asEsc(k) + '">' + _asIconSvg(k) + '<span>→</span>' + _asIconSvg(_asCur.icons[k])
      + '<span class="as-setup-name">' + _asEsc(k) + ' → ' + _asEsc(_asCur.icons[k]) + '</span>'
      + '<button type="button" data-act="icon-clr" class="as-danger" title="Icône d\'origine">✕</button></div>';
  });
  if (_asCur.fonts.trim() || _asCur.css.trim()) h += '<div class="as-grp">Divers</div>';
  if (_asCur.fonts.trim()) h += '<div class="as-setup"><span class="as-setup-name">Polices ajoutées : ' + _asEsc(_asCur.fonts) + '</span>'
    + '<button type="button" data-act="mine-fonts" class="as-danger">✕</button></div>';
  if (_asCur.css.trim()) h += '<div class="as-setup"><span class="as-setup-name">CSS libre (écrit à la main)</span>'
    + '<button type="button" data-act="mine-css" class="as-danger">✕</button></div>';
  h += '<div class="as-grp">Tout enlever</div><div class="as-row"><button type="button" data-act="reset-all" class="as-danger">Tout réinitialiser (apparence d\'origine)</button></div>';
  return h;
}
// Écrit la valeur d'une ligne (règle de style.css, variable ou règle générale) dans l'état local.
function _asSetField(row, val) {
  const nrEl = row.closest('[data-newrule]');
  if (nrEl) {
    const sel = nrEl.dataset.newrule;
    let id = Object.keys(_asCur.rules).find(k => _asCur.rules[k].sel === sel);
    if (!id) {
      id = _asNewId('r');
      const orders = Object.values(_asCur.rules).map(r => r.order);
      // Réglage général (data-gen) : rangé en tête, pour qu'un réglage précis de même force passe devant.
      const order = nrEl.dataset.gen === '1' ? Math.min(0, ...orders) - 1 : Math.max(0, ...orders) + 1;
      const deep = nrEl.dataset.deep !== undefined ? nrEl.dataset.deep === '1' : !!(_asInspEl && _asInspEl.closest('button'));
      _asCur.rules[id] = { sel, label: nrEl.dataset.label || (_asInspEl ? _asElName(_asInspEl) : sel), order, deep, props: {} };
    }
    _asCur.rules[id].props[row.dataset.prop] = val;
    _asSyncAlign(nrEl, _asCur.rules[id], row.dataset.prop, val);
    nrEl.removeAttribute('data-newrule');
    nrEl.dataset.rid = id;
    return;
  }
  const eidEl = row.closest('[data-eid]');
  if (eidEl) {
    const id = eidEl.dataset.eid;
    let ed = _asCur.edits[id];
    if (!ed) {
      const en = _asRuleById(id);
      if (!en) return;
      ed = _asCur.edits[id] = { sel: en.sel, media: en.media, n: en.n, props: {} };
    }
    ed.props[row.dataset.prop] = eidEl.dataset.imp === '1' && String(val).trim() && !/!important\s*$/i.test(val) ? val + ' !important' : val;
    return;
  }
  const varEl = row.closest('[data-var]');
  if (varEl) { _asCur.vars[varEl.dataset.var] = val; return; }
  const ruleEl = row.closest('[data-rid]');
  const r = ruleEl && _asCur.rules[ruleEl.dataset.rid];
  if (r) { r.props[row.dataset.prop] = val; _asSyncAlign(ruleEl, r, row.dataset.prop, val); }
}

function _asOnField(e, commit) {
  const t = e.target;
  if (t.closest('.color-picker-field')) return;
  const f = t.dataset.f;
  if (f === 'preview') { _asPreviewOff = t.checked; _asApply(); return; }
  if (f === 'tech') {
    if (commit) { _asTech = t.checked; try { localStorage.setItem('lmAsTech', _asTech ? '1' : '0'); } catch (err) {} _asRender(); }
    return;
  }
  if (f === 's-addprop') {
    if (!commit || !t.value) return;
    _asSExtra.add(t.dataset.sel + '|' + t.value);
    _asRender();
    return;
  }
  if (f === 's-hide') {
    if (!commit) return;
    const row = t.closest('[data-prop]');
    _asSetField(row, t.checked ? 'none' : '');
    const w = row.closest('[data-rid]');
    if (w && _asCur.rules[w.dataset.rid]) { delete _asCur.rules[w.dataset.rid].props.display; if (t.checked) _asCur.rules[w.dataset.rid].props.display = 'none'; else _asDropEmptyRule(w.dataset.rid); }
    _asCommit(); _asRender();
    return;
  }
  if (f === 'catalog') {
    if (!commit || !t.value) return;
    _asAddRule(t.value, t.options[t.selectedIndex].textContent);
    return;
  }
  if (f === 'css') { _asCur.css = t.value; if (commit) _asCommit(); else _asApply(); return; }
  if (f === 'fonts') { if (commit) { _asCur.fonts = t.value; _asCommit(); _asRender(); } return; }
  if (f === 'xsearch') {
    if (commit) return;
    _asXQuery = t.value;
    clearTimeout(_asXTimer);
    _asXTimer = setTimeout(_asRefreshAllResults, 150);
    return;
  }
  if (f === 'addprop') {
    if (!commit || !t.value) return;
    const eEl = t.closest('[data-eid]'), rEl = t.closest('[data-rid]');
    const key = eEl ? 'e:' + eEl.dataset.eid : rEl ? 'r:' + rEl.dataset.rid : null;
    if (!key) return;
    (_asPending[key] = _asPending[key] || []).push(t.value);
    _asRender();
    return;
  }
  if (f === 'xsec') { if (commit) { _asXSec = t.value; _asRefreshAllResults(); } return; }
  if (f === 'xmod') { _asXModOnly = t.checked; if (commit) _asRefreshAllResults(); return; }
  if (f === 'iused') { if (!commit) { _asIconUsedQuery = t.value; clearTimeout(_asXTimer); _asXTimer = setTimeout(() => { _asRender(); const i = _asPanel.querySelector('[data-f="iused"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 200); } return; }
  if (f === 'igal') {
    if (commit) return;
    _asIconGalQuery = t.value;
    clearTimeout(_asXTimer);
    _asXTimer = setTimeout(() => { const g = _asPanel.querySelector('.as-igal'); if (g) g.innerHTML = _asRenderGallery(); }, 150);
    return;
  }
  if (t.hasAttribute('data-iconrep')) {
    if (!commit) return;
    const name = t.closest('[data-icon]').dataset.icon, v = t.value.trim();
    if (v && !_asIconKey(v)) { t.classList.add('as-bad'); return; }
    if (v) _asCur.icons[name] = _asIconKey(v); else delete _asCur.icons[name];
    _asCommit(); _asRender();
    return;
  }
  // Contrôle d'un éditeur visuel (curseur, case, liste) : la valeur est recomposée à partir de la ligne.
  if (t.dataset.c) {
    const crow = t.closest('[data-ed]');
    if (crow) _asCtlChanged(crow, commit, t.dataset.c);
    return;
  }
  // Valeur exacte tapée (Détails techniques, ou réglage technique).
  const row = t.closest('[data-prop]');
  if (row && t.hasAttribute('data-pv')) {
    _asSetField(row, t.value);
    row.classList.toggle('as-set', t.value.trim() !== '');
    if (commit) { _asCommit(); _asVerifyInsp(row); _asRender(); } else _asApply();
    return;
  }
  const rf = t.dataset.rf;
  const ruleEl = t.closest('[data-rid]');
  const r = ruleEl && _asCur.rules[ruleEl.dataset.rid];
  if (!rf || !r) return;
  if (rf === 'label') r.label = t.value;
  else if (rf === 'sel') r.sel = t.value;
  else if (rf === 'deep') r.deep = t.checked;
  if (rf === 'deep' || rf === 'sel') { if (commit) _asCommit(); else _asApply(); }
  else if (commit) _asCommit();
  if (commit && (rf === 'sel' || rf === 'label')) _asRender(); // titre, nombre d'éléments, valeurs d'origine
}

function _asOnClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  const ruleEl = b.closest('[data-rid]');
  const rid = ruleEl && ruleEl.dataset.rid;
  const eidEl = b.closest('[data-eid]');
  const eid = eidEl && eidEl.dataset.eid;
  const setupEl = b.closest('[data-sid]');
  const sid = setupEl && setupEl.dataset.sid;
  const iconEl = b.closest('[data-icon]');
  const icon = iconEl && iconEl.dataset.icon;
  switch (act) {
    case 'close': _asClosePanel(); break;
    case 'tab': _asTab = b.dataset.tab; _asRender(); break;
    case 'undo': _asDoUndo(); break;
    case 'pick': if (_asPicking) _asStopPick(); else _asStartPick(); break;
    case 'pick-close': _asPickCandidates = null; _asFlash(null); _asRender(); break;
    case 'cand': {
      const c = _asPickCandidates && _asPickCandidates.list[+b.dataset.i];
      if (!c) return;
      _asFlash(null);
      _asAddRule(c.sel, '');
      break;
    }
    case 'add-sel': _asAddRule('', ''); break;
    case 'toggle': _asOpenRuleId = _asOpenRuleId === rid ? null : rid; _asRender(); break;
    case 'xtoggle': _asXOpen = _asXOpen === eid ? null : eid; _asRender(); break;
    case 'xshow': { const en = _asRuleById(eid); if (en) _asShowEls(_asQSA(_asQuerySel(en.sel)) || []); break; }
    case 'insp-anc': { const x = _asInspChain[+b.dataset.i]; if (x) { _asInspect(x); _asRender(); } break; }
    case 'insp-state': _asInspStateKey = b.dataset.key; _asRender(); break;
    case 'insp-show': if (_asInspEl) _asShowEls([_asInspEl]); break;
    case 'insp-adv': _asInspAdvanced = !_asInspAdvanced; _asRender(); break;
    case 'insp-scope': _asInspScope[b.closest('[data-sprop]').dataset.sprop] = b.dataset.v; _asRender(); break;
    case 'gen-toggle': _asGenOpen[b.dataset.key] = !_asGenOpen[b.dataset.key]; _asRender(); break;
    case 'gen-force': _asAddRule(b.dataset.sel, b.dataset.label); break;
    case 'xscope': _asXScope = b.dataset.v; _asRender(); break;
    case 'xreset':
      if (!_asConfirm2('xreset:' + eid, b)) return;
      delete _asCur.edits[eid];
      _asCommit(); _asRender();
      break;
    case 'xdel-orphan':
      delete _asCur.edits[b.closest('[data-oid]').dataset.oid];
      _asCommit(); _asRender();
      break;
    case 'up': case 'down': {
      const list = _asSortedRules(_asCur);
      const i = list.findIndex(r => r.id === rid), j = act === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= list.length) return;
      list.forEach((r, k) => { _asCur.rules[r.id].order = k + 1; });
      _asCur.rules[list[i].id].order = j + 1;
      _asCur.rules[list[j].id].order = i + 1;
      _asCommit(); _asRender();
      break;
    }
    case 'del-rule':
      if (!_asConfirm2('del-rule:' + rid, b)) return;
      delete _asCur.rules[rid];
      if (_asOpenRuleId === rid) _asOpenRuleId = null;
      _asFlash(null);
      _asCommit(); _asRender();
      break;
    case 'clr': {
      const row = b.closest('[data-prop]');
      const varEl = b.closest('[data-var]');
      if (eid) { if (_asCur.edits[eid]) delete _asCur.edits[eid].props[row.dataset.prop]; }
      else if (varEl) delete _asCur.vars[varEl.dataset.var];
      else if (_asCur.rules[rid]) {
        const r = _asCur.rules[rid], p = row.dataset.prop;
        delete r.props[p];
        if (p === 'text-align') { delete r.props['justify-content']; delete r.props['align-items']; }
        _asSExtra.delete(r.sel + '|' + p);
        if (_asTab === 'simple') _asDropEmptyRule(rid);
      }
      _asCommit(); _asRender();
      break;
    }
    case 'mine-del': {
      const p = b.closest('[data-mprop]').dataset.mprop;
      if (rid && _asCur.rules[rid]) {
        delete _asCur.rules[rid].props[p];
        if (p === 'text-align') { delete _asCur.rules[rid].props['justify-content']; delete _asCur.rules[rid].props['align-items']; }
        _asDropEmptyRule(rid);
      }
      else if (eid && _asCur.edits[eid]) delete _asCur.edits[eid].props[p];
      _asFlash(null); _asCommit(); _asRender();
      _asMsg('Réglage enlevé (« Annuler » en haut pour revenir en arrière).');
      break;
    }
    case 'mine-del-all': {
      const varEl = b.closest('[data-var]');
      if (varEl) delete _asCur.vars[varEl.dataset.var];
      else if (rid) delete _asCur.rules[rid];
      else if (eid) delete _asCur.edits[eid];
      _asFlash(null); _asCommit(); _asRender();
      _asMsg('Enlevé (« Annuler » en haut pour revenir en arrière).');
      break;
    }
    case 's-close': { // ferme un réglage ajouté (et enlève sa valeur s'il en a reçu une entre-temps)
      const k = b.dataset.k, i = k.lastIndexOf('|'), sel = k.slice(0, i), p = k.slice(i + 1);
      _asSExtra.delete(k);
      const id = Object.keys(_asCur.rules).find(x => _asCur.rules[x].sel === sel);
      if (id) {
        delete _asCur.rules[id].props[p];
        if (p === 'text-align') { delete _asCur.rules[id].props['justify-content']; delete _asCur.rules[id].props['align-items']; }
        _asDropEmptyRule(id);
        _asCommit();
      }
      _asFlash(null); _asRender();
      break;
    }
    case 's-back': _asInspEl = null; _asSClicked = null; _asFlash(null); _asRender(); break;
    case 's-sec': { const k = b.dataset.k, o = !_asSOpen[k]; _asSOpen = {}; if (o) _asSOpen[k] = true; _asFlash(null); _asRender(); break; }
    case 'sgroup': _asSGroup = _asSGroup === +b.dataset.i ? -1 : +b.dataset.i; _asSGroupHover = false; _asFlash(null); _asRender(); break;
    case 'sgroup-hover': _asSGroupHover = b.dataset.v === '1'; _asRender(); break;
    case 'mine-show': { const r = _asCur.rules[rid]; if (r) _asShowEls(_asQSA(_asQuerySel(r.sel)) || []); break; }
    case 'mine-fonts': _asCur.fonts = ''; _asCommit(); _asRender(); break;
    case 'mine-css': _asCur.css = ''; _asCommit(); _asRender(); break;
    case 'ctl-chip': {
      const row = b.closest('[data-ed]'), h = row && row.querySelector('[data-c="' + b.dataset.target + '"]');
      if (!h) return;
      h.value = b.dataset.v;
      _asCtlChanged(row, true, b.dataset.target);
      break;
    }
    case 'raw': { const r = b.closest('[data-prop]').querySelector('.as-raw'); if (r) r.classList.toggle('hidden'); break; }
    case 'gfont': {
      const list = (_asCur.fonts || '').split(',').map(x => x.trim()).filter(Boolean), f = b.dataset.v;
      _asCur.fonts = (list.includes(f) ? list.filter(x => x !== f) : list.concat(f)).join(', ');
      _asCommit(); _asRender();
      break;
    }
    case 'icon-target': _asIconTarget = _asIconTarget === icon ? null : icon; _asRender(); break;
    case 'icon-pick':
      if (!_asIconTarget) return;
      _asCur.icons[_asIconTarget] = b.dataset.key;
      _asCommit(); _asRender();
      break;
    case 'icon-clr': delete _asCur.icons[icon]; _asCommit(); _asRender(); break;
    case 'icon-style': _asAddRule('svg[data-lucide="' + icon + '"], svg.lucide-' + icon, 'Icône ' + icon); break;
    case 'icon-from-pick':
      _asIconTarget = b.dataset.icon;
      _asIconUsedQuery = b.dataset.icon;
      _asTab = 'icons';
      _asRender();
      break;
    case 'save-setup': {
      const input = b.closest('.as-row').querySelector('[data-new="setup"]');
      const name = input.value.trim() || ('Setup du ' + _asFmtDate(Date.now()));
      _asRef().child('setups/' + _asNewId('s')).set(sanitizeForFirebase({ name, savedAt: Date.now(), data: JSON.parse(_asStable(_asCur)) }))
        .catch(err => console.warn('appStyle setup save error:', err));
      input.value = '';
      break;
    }
    case 'over-setup':
      if (!_asConfirm2('over:' + sid, b)) return;
      _asRef().child('setups/' + sid).update(sanitizeForFirebase({ savedAt: Date.now(), data: JSON.parse(_asStable(_asCur)) }))
        .catch(err => console.warn('appStyle setup save error:', err));
      break;
    case 'del-setup':
      if (!_asConfirm2('del:' + sid, b)) return;
      // Sauvegardes automatiques supprimables aussi (demandé 2026-12-02) ; celle de la session en cours se
      // recrée à la prochaine modif.
      if (sid === '__auto__') _asRef().child('autoBackup').remove();
      else if (sid[0] === '~') { if (sid.slice(1) === _asSessionId) clearTimeout(_asSessionTimer); _asRef().child('sessions/' + sid.slice(1)).remove(); }
      else _asRef().child('setups/' + sid).remove();
      break;
    case 'load-setup': {
      const src = sid === '__auto__' ? _asAutoBackup : sid[0] === '~' ? _asSessions[sid.slice(1)] : _asSetups[sid];
      if (!src) return;
      if (sid !== '__auto__') _asSaveAutoBackup();
      _asCur = _asNormalize(src.data);
      _asOpenRuleId = null;
      _asCommit(); _asRender();
      break;
    }
    case 'reset-all':
      if (!_asConfirm2('reset', b)) return;
      _asSaveAutoBackup();
      _asCur = _asNormalize(null);
      _asOpenRuleId = null;
      _asCommit(); _asRender();
      break;
  }
}