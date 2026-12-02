/* ═══════════════════════════════════════════════
   LesMichels — app.js
═══════════════════════════════════════════════ */

// ──────────────────────────────────────────────
// Lien direct Tier List : comparaison (?compareTierlists=)
// ──────────────────────────────────────────────
const _soloGridParams = new URLSearchParams(window.location.search);

let _compareTierlistIds = (_soloGridParams.get('compareTierlists') || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
let _compareModeApplied = false;

// Page actuellement affichée (mise à jour par window._switchPage) — sert à ne charger le contenu
// lourd (grilles/images) d'un bingo ou d'une tierlist que si sa page est réellement affichée, plutôt
// que de tout précharger dès l'arrivée sur l'accueil (cf _bingoLoadActivePageContent/_tlLoadActivePageContent).
let _currentPage = 'folders';
// true quand un rendu Tier List a été sauté parce que sa page était masquée (cf _tlRenderIfVisible) —
// rattrapé par _switchPage en arrivant sur Tier List.
let _tlRenderDeferred = false;
// Empreinte (cf _bingoGridRenderKey) de ce qu'affichait le dernier renderGrid() complet, null si
// inconnue — permet au listener d'index Bingo de sauter la reconstruction des grilles quand rien de
// ce qu'elles affichent n'a changé.
let _bingoLastGridRenderKey = null;
// true dès que l'utilisateur a cliqué sur un onglet de nav (via window._switchPage) — loadUserPrefs()
// s'en sert pour ne forcer l'accueil qu'au tout premier chargement (avant toute navigation manuelle),
// jamais après : sinon un chargement de prefs qui répond en retard renverrait l'utilisateur sur
// l'accueil en pleine navigation vers Dossiers/Bingo/Tier List, écrasant son geste sans prévenir.
let _userNavigated = false;

// ──────────────────────────────────────────────
// Désactivation des bulles d'aide (tooltips title="...")
// Pour les réactiver : mettre DISABLE_TITLE_TOOLTIPS à false
// ──────────────────────────────────────────────
const DISABLE_TITLE_TOOLTIPS = true;
if (DISABLE_TITLE_TOOLTIPS) {
  const _titleDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'title')
    || Object.getOwnPropertyDescriptor(Element.prototype, 'title');
  if (_titleDesc && _titleDesc.set) {
    Object.defineProperty(HTMLElement.prototype, 'title', {
      configurable: true,
      enumerable: _titleDesc.enumerable,
      get: _titleDesc.get,
      set() { /* bulles d'aide désactivées */ }
    });
  }
  // Vide aussi les title="..." déjà présents dans le HTML statique
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[title]').forEach(el => el.removeAttribute('title'));
  });
}

// ──────────────────────────────────────────────
// Icônes Lucide (remplacement progressif des emojis)
// Ré-appeler lucide.createIcons() après tout ajout dynamique de <i data-lucide>
// ──────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) lucide.createIcons();
});

// ──────────────────────────────────────────────
// Clic en dehors du contenu d'un modal (sur l'overlay lui-même) = fermeture, pour tous les modaux
// (délégation globale plutôt qu'un handler par modal). Les boutons croix/Annuler ont été retirés du
// HTML ; ce dispatch appelle directement la même fonction de fermeture que ces boutons appelaient
// (certains modaux font plus que masquer, ex. _tlClosePresetEditModal rouvre le hub parent — d'où le
// dispatch par fonction plutôt qu'un simple classList.add('hidden') générique). #modal-auth exclu :
// connexion obligatoire. Table résolue en lazy (arrow functions) car les fonctions référencées sont
// définies plus loin dans ce fichier.
// ──────────────────────────────────────────────
const MODAL_CLOSE_FNS = {
  // Fermé au mousedown sur le fond : le click qui suit ne doit pas désélectionner l'élément zoomé.
  'tl-modal-img-zoom': () => { _tlCloseImgZoom(); _tlZoomCloseGuard = true; },
  'tl-modal-new': () => tlModalNew.classList.add('hidden'),
  'tl-modal-tier': () => { tlModalTier.classList.add('hidden'); tlTierModalCtx = null; },
  'tl-modal-generate-from-template': () => tlModalGenerate.classList.add('hidden'),
  'tl-modal-move': () => { tlModalMove.classList.add('hidden'); _tlMoveTargetId = null; },
  'tl-modal-folder': () => tlModalFolder.classList.add('hidden'),
  'tl-modal-tiers-source': () => tlModalTiersSource.classList.add('hidden'),
  'tl-modal-import-tiers-pick': () => _tlCloseImportTiersPickModal(),
  'tl-modal-preset-edit': () => _tlClosePresetEditModal(),
  'tl-modal-imgname': () => _tlCancelRenameImgModal(),
  'tl-modal-confirm-reset': () => _tlModalConfirmReset.classList.add('hidden'),
  'modal-new-folder': () => closeNewThemeModal(),
  'modal-move-folder': () => closeMoveFolderModal(),
  'modal-element-presets': () => closeElementPresetsModal(),
  'modal-bingo-stats': () => closeBingoStatsModal(),
  'modal-grids': () => closeNewGridModal(),
  'modal-confirm-signout': () => document.getElementById('modal-confirm-signout').classList.add('hidden'),
  'modal-prefs': () => closePrefsModal(),
  'modal-generate-choice': () => closeGenerateChoiceModal(),
  'modal-confirm-clear': () => {
    document.getElementById('modal-confirm-clear').classList.add('hidden');
    _clearCellCallback = null;
  },
  'modal-confirm-current-event': () => closeConfirmCurrentEventModal(),
  'modal-confirm-delete': () => closeConfirmDeleteModal(),
  'modal-dialog': () => _uiDialogClose(false),
};
document.addEventListener('mousedown', (e) => {
  if (!e.target.classList.contains('modal-overlay') || e.target.id === 'modal-auth') return;
  const fn = MODAL_CLOSE_FNS[e.target.id];
  if (fn) fn();
  else e.target.classList.add('hidden');
});

// ──────────────────────────────────────────────
// Audio singleton + effets Bingo
// ──────────────────────────────────────────────
let _bingoAudio = null;
function playBingoSound() {
  try {
    if (!_bingoAudio) {
      _bingoAudio = new Audio('sounds/bingo-line.mp3');
      _bingoAudio.volume = 0.6;
    }
    _bingoAudio.currentTime = 0;
    _bingoAudio.play().catch(() => { /* lecture bloquée (autoplay) ou fichier absent */ });
  } catch (e) { /* audio non disponible */ }
}

function launchConfetti(targetEl, gridId) {
  const rect = targetEl ? targetEl.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const canvas = document.createElement('canvas');
  canvas.width  = Math.round(rect.width);
  canvas.height = Math.round(rect.height);
  canvas.style.cssText = `position:fixed;top:${rect.top}px;left:${rect.left}px;width:${rect.width}px;height:${rect.height}px;pointer-events:none;z-index:9999;`;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const colors = ['#f94144','#f3722c','#f9c74f','#90be6d','#43aa8b','#577590','#e07be5','#ffffff','#ff85e1'];

  // Chaque fusée explose en étoile de particules
  function makeFirework() {
    const x = canvas.width  * (0.10 + Math.random() * 0.80);
    const y = canvas.height * (0.05 + Math.random() * 0.60);
    const color  = colors[Math.floor(Math.random() * colors.length)];
    const color2 = colors[Math.floor(Math.random() * colors.length)];
    const count  = 20 + Math.floor(Math.random() * 15);
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const speed = 2.5 + Math.random() * 5;
      // Alterner deux couleurs pour un effet bicolore
      const col = i % 2 === 0 ? color : color2;
      return { x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, color: col, life: 1, decay: 0.008 + Math.random() * 0.007, size: 2 + Math.random() * 2.5 };
    });
  }

  let particles = [];
  // 3 explosions immédiates au départ
  for (let i = 0; i < 3; i++) particles.push(...makeFirework());

  const totalDuration = 3000;
  const burstInterval = 600;
  let lastBurst = performance.now();
  const startTime = performance.now();

  function step(now) {
    const elapsed = now - startTime;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Nouvelles salves jusqu'à 2.4s pour laisser les dernières particules finir dans les 3s
    if (now - lastBurst > burstInterval && elapsed < 2400) {
      const count = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) particles.push(...makeFirework());
      lastBurst = now;
    }

    particles.forEach(p => {
      p.x  += p.vx;
      p.y  += p.vy;
      p.vy += 0.06;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= p.decay;
      const a = Math.max(0, p.life * p.life);
      ctx.globalAlpha = a;
      ctx.shadowBlur = 2;
      ctx.shadowColor = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
    });
    ctx.shadowBlur = 0;

    particles = particles.filter(p => p.life > 0);

    if (elapsed < totalDuration || particles.length > 0) {
      requestAnimationFrame(step);
    } else {
      canvas.remove();
      _fireworksActiveByGrid[gridId] = false;
    }
  }
  _fireworksActiveByGrid[gridId] = true;
  requestAnimationFrame(step);
}

// Suivi du nombre de lignes bingo par grille pour ne déclencher qu'au changement
const _prevBingoLines = {};
let _bingoReadyForEffect = false; // évite le déclenchement au premier rendu (chargement)
const _fireworksActiveByGrid = {};

function triggerBingoEffectIfNew(gridId, lineCount) {
  const prev = _prevBingoLines[gridId] !== undefined ? _prevBingoLines[gridId] : lineCount;
  _prevBingoLines[gridId] = lineCount;
  if (_bingoReadyForEffect && lineCount > prev && lineCount > 0) {
    playBingoSound();
    if (!_fireworksActiveByGrid[gridId]) {
      const wrapperEl = document.querySelector(`.grid-view-wrapper[data-grid-id="${gridId}"]`);
      launchConfetti(wrapperEl, gridId);
    }
  }
}

function setBingoReadyForEffect() {
  _bingoReadyForEffect = true;
}

// ──────────────────────────────────────────────
// Authentification Firebase Google
// ──────────────────────────────────────────────
let currentUser = null;
let currentPseudo = null;

const _auth = firebase.auth();

function setupAuth() {
  const modalAuth    = document.getElementById('modal-auth');
  const btnGoogle    = document.getElementById('btn-google-signin');
  const btnSignout   = document.getElementById('btn-signout');

  btnGoogle.addEventListener('click', () => {
    const provider = new firebase.auth.GoogleAuthProvider();
    _auth.signInWithPopup(provider).catch(err => {
      console.error('Erreur connexion Google:', err);
      uiAlert('Erreur lors de la connexion. Réessaie.', 'Connexion');
    });
  });

  const formEmail    = document.getElementById('form-email-signin');
  const inputEmail   = document.getElementById('input-email-signin');
  const inputPassword = document.getElementById('input-password-signin');

  formEmail.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('auth-error').textContent = '';
    const pseudoEmail = inputEmail.value.trim().toLowerCase() + '@lesmichels.local';
    _auth.signInWithEmailAndPassword(pseudoEmail, inputPassword.value).catch(err => {
      console.error('Erreur connexion pseudo:', err);
      document.getElementById('auth-error').textContent = 'Pseudo ou mot de passe incorrect.';
    });
  });

  btnSignout.addEventListener('click', () => {
    document.getElementById('modal-confirm-signout').classList.remove('hidden');
  });

  // Menu Profil : Préférences + Se déconnecter (#btn-signout ci-dessus), ouvert par #page-switcher-profile
  // (cf setupPageSwitcher) ; tout clic ailleurs (y compris sur un item) le referme.
  const profileMenu = document.getElementById('profile-menu');
  document.addEventListener('click', () => profileMenu.classList.add('hidden'));
  document.getElementById('btn-open-prefs').addEventListener('click', openPrefsModal);

  const ALLOWED_UIDS = [
    'qvXEXn9zarMPaK0l9AH4PDtxsVG3',
    'VDpOI5BckhR7cmu3Bl7lzWj0wpH2',
    'KXEWIJplDrdqGnUSJA7Pvnr7aRx2',
    'Ju1gJx4dqmW2OwHcE1sDdq7Odff1',
    'GZ1u5gEoVBSC3Ujgd1coPDui0Qu2',
    'DF7RxxHCcLWRU3dKFRaamEjR1so1'
  ];

  _auth.onAuthStateChanged(user => {
    if (user) {
      if (!ALLOWED_UIDS.includes(user.uid)) {
        _auth.signOut();
        modalAuth.classList.remove('hidden');
        document.getElementById('auth-error').textContent = 'Accès non autorisé !';
        return;
      }
      document.getElementById('auth-error').textContent = '';
      currentUser  = user;
      currentPseudo = user.displayName || user.email;
      modalAuth.classList.add('hidden');
      loadUserPrefs();
      _asListen(); // réglages d'affichage partagés (appStyle), appliqués à tout le monde
    } else {
      _asUnlisten();
      currentUser   = null;
      currentPseudo = null;
      _prefsReady            = false;
      _localActiveFolderId   = null;
      _selectedGridsByFolder = {};
      _mainGridByFolder = {};
      _localFavGridTitle = '';
      _favElementPresetIds = {};
      _selectedGridIds = [];
      _localShowNewBadge = true;
      _tlLocalShowLabels       = null;
      _tlLocalImgSize          = null;
      _tlLocalUnplacedImgSize  = null;
      _tlLocalUnplacedShowLabels = null;
      _tlLocalUnplacedHidden   = false;
      _tlLocalSingleRow        = false;
      _tlApplySingleRow();
      _tlLocalSsUnplacedOnly   = false;
      _tlApplySsUnplacedOnlyBtn();
      _tlLocalUnplacedSortByList = {};
      _tlLocalSplit           = null;
      _tlLocalActiveTierlistId = null;
      _tlLocalActiveFolderId   = null;
      _tlLocalNoSelection      = false;
      modalAuth.classList.remove('hidden');
    }
  });
}

setupAuth();

// ──────────────────────────────────────────────
// Admin de l'application = UN SEUL compte : jerome@lesmichels.local (reconnu par son UID).
// Toute fonctionnalité « admin » est réservée à ce compte : la masquer aux autres avec isAdmin(), et
// si elle écrit dans Firebase, réserver aussi l'écriture à ce même UID dans database.rules.json.
// ──────────────────────────────────────────────
const ADMIN_UID = 'DF7RxxHCcLWRU3dKFRaamEjR1so1';
function isAdmin() {
  return !!(currentUser && currentUser.uid === ADMIN_UID);
}

// ──────────────────────────────────────────────
// Firebase — références
// ──────────────────────────────────────────────
const _dbBingo = window._db.ref('bingo');

// ──────────────────────────────────────────────
// Préférences utilisateur — Firebase par uid
// ──────────────────────────────────────────────
function _dbPrefs() {
  if (!currentUser) return null;
  return window._db.ref('users/' + currentUser.uid + '/prefs');
}

function saveUserPrefs(patch) {
  const ref = _dbPrefs();
  if (!ref) return;
  ref.update(patch).catch(e => console.warn('Prefs save error:', e));
}

function loadUserPrefs() {
  const ref = _dbPrefs();
  if (!ref) return;
  _prefsReady = false;
  ref.once('value').then(snap => {
    const prefs = snap.val() || {};
    if (prefs.showNewBadge     != null) _localShowNewBadge     = !!prefs.showNewBadge;
    // Prefs dossiers (nouvelle structure)
    if (prefs.activeFolderId   != null) _localActiveFolderId   = prefs.activeFolderId;
    if (prefs.selectedGrids    != null) {
      try { _selectedGridsByFolder = typeof prefs.selectedGrids === 'object' ? prefs.selectedGrids : JSON.parse(prefs.selectedGrids); }
      catch { _selectedGridsByFolder = {}; }
    }
    if (prefs.mainGridByFolder != null) {
      try { _mainGridByFolder = typeof prefs.mainGridByFolder === 'object' ? prefs.mainGridByFolder : JSON.parse(prefs.mainGridByFolder); }
      catch { _mainGridByFolder = {}; }
    }
    if (typeof prefs.favGridTitle === 'string') _localFavGridTitle = prefs.favGridTitle;
    _favElementPresetIds = (prefs.favElementPresets && typeof prefs.favElementPresets === 'object') ? prefs.favElementPresets : {};
    // Migration prefs anciens formats vers nouvelle structure
    if (!prefs.activeFolderId && prefs.activeThemeId) {
      _localActiveFolderId = prefs.activeThemeId;
      saveUserPrefs({ activeFolderId: _localActiveFolderId, activeThemeId: null, activeSubthemeId: null });
    }
    // Soirée en cours : stockée dans state (Firebase partagé), pas dans les prefs
    // Prefs tierlist
    if (prefs.tlShowLabels        != null) _tlLocalShowLabels       = !!prefs.tlShowLabels;
    if (prefs.tlImgSize           != null) _tlLocalImgSize          = prefs.tlImgSize;
    if (prefs.tlUnplacedImgSize   != null) _tlLocalUnplacedImgSize  = prefs.tlUnplacedImgSize;
    if (prefs.tlUnplacedShowLabels != null) _tlLocalUnplacedShowLabels = !!prefs.tlUnplacedShowLabels;
    if (prefs.tlUnplacedHidden    != null) _tlLocalUnplacedHidden   = !!prefs.tlUnplacedHidden;
    _tlLocalSingleRow = !!prefs.tlSingleRow;
    _tlApplySingleRow();
    _tlLocalSsUnplacedOnly = !!prefs.tlSlideshowUnplacedOnly;
    _tlApplySsUnplacedOnlyBtn();
    if (prefs.tlUnplacedSortByList && typeof prefs.tlUnplacedSortByList === 'object') _tlLocalUnplacedSortByList = prefs.tlUnplacedSortByList;
    if (prefs.tlSplit             != null) _tlLocalSplit            = prefs.tlSplit;
    if (prefs.tlActiveTierlistId  != null) _tlLocalActiveTierlistId = prefs.tlActiveTierlistId;
    if (prefs.tlActiveFolderId    != null) _tlLocalActiveFolderId   = prefs.tlActiveFolderId;
    if (prefs.tlNoSelection       != null) _tlLocalNoSelection      = !!prefs.tlNoSelection;
    // Page active — l'app démarre sur l'accueil, puis bascule sur la soirée en cours s'il y en a une (_openCurrentEventAtStartupIfNeeded) ; prefs.activePage n'est utilisée que pour les changements d'onglet en cours
    // de session. _userNavigated protège contre le cas où ce .once('value') répond APRÈS que
    // l'utilisateur ait déjà cliqué sur un autre onglet (Dossiers, Bingo…) : sans cette garde, la page
    // était renvoyée de force vers l'accueil en pleine navigation, écrasant le geste de l'utilisateur
    // sans prévenir (bug constaté : "Dossiers > Tier List" cliqué tôt ne s'affichait jamais).
    if (window._switchPage && !_userNavigated) _switchPage('folders');
    _prefsReady = true;
    // Re-render seulement si les données Bingo sont déjà chargées
    if (_firebaseReady) {
      _applyPrefsAndRender();
    }
  }).catch(e => console.warn('Prefs load error:', e));
}

function _applyCompareTierlistModeIfNeeded() {
  if (_compareTierlistIds.length < 2) return;
  const tls = _compareTierlistIds
    .map(id => tlState.tierlists.find(t => t.id === id && !t.archived))
    .filter(Boolean);
  if (tls.length < 2) {
    // Une tierlist comparée a été supprimée/archivée entre-temps : on garde le dernier rendu affiché.
    return;
  }
  // Le mode comparaison ne compare que des tierlists d'un même groupe (confirmé) — même souscription
  // que le cas "groupe actif" (_tlUpdateActiveGroupSubscription la privilégie déjà quand ≥2 ids
  // comparés). Ici on s'assure seulement que le chargement a eu le temps de fusionner avant rendu.
  _tlUpdateActiveGroupSubscription();
  if (!_compareModeApplied) {
    _compareModeApplied = true;
    // Liste affichée = une des listes comparées (gros boutons Chemin/Liste et bouton Mode justes).
    _tlLocalActiveTierlistId = tls[0].id;
    if (window._switchPage) window._switchPage('tierlist');
    document.body.classList.add('compare-tierlist-mode');
    tlUpdateUndoBtn();
    _tlUpdateModeBtn();
  }
  document.title = 'Comparaison : ' + _tlCommonTitlePath(tls);
  _tlCompareGroupMembers = tls;
  _tlCompareSelectedIds = tls.map(t => t.id);
  if (typeof _tlRenderCompareListsMenu === 'function') _tlRenderCompareListsMenu();
  _tlRenderCompareView(tls);
}

// Sortie du mode comparaison (état seul, sans rendu : l'appelant fait tlRender, ou est tlRender).
function _exitCompareTierlistMode() {
  document.body.classList.remove('compare-tierlist-mode');
  document.title = 'LesMichels';
  // Empêche le listener Firebase (tierlist/index) de rouvrir le mode au prochain snapshot
  _compareTierlistIds = [];
  _compareModeApplied = false;
  _tlCompareGroupMembers = null;
  _tlCompareSelectedIds = null;
  // _tlRenderCompareView() démasque la vue indépendamment de la classe du body — sans ça
  // elle reste visible même après la sortie du mode.
  document.getElementById('tl-compare-view')?.classList.add('hidden');
  // Vidée aussi : ses cartes cachées (placées AVANT .tl-layout dans le DOM) étaient trouvées en premier
  // par les document.querySelector(`.tl-img-card[data-img-id=…]`) du mode Classique (sélection, glisser).
  const compareView = document.getElementById('tl-compare-view');
  if (compareView) compareView.innerHTML = '';
  document.getElementById('tl-compare-lists-menu')?.classList.add('hidden');
  if (typeof _tlUpdateActiveGroupSubscription === 'function') _tlUpdateActiveGroupSubscription();
}

// async : appelée depuis plusieurs points (chargement des prefs, snapshot d'index, souscription
// active) sans garantie que le dossier actif résolu ICI (après validation/prefs) ait déjà son
// contenu lourd en mémoire — notamment le cas où loadUserPrefs() se termine APRÈS le premier
// snapshot d'index (activeFolder() valait alors null, donc _bingoEnsureSeasonLoaded n'avait rien
// à charger) : _applyPrefsAndRender s'assure elle-même du chargement plutôt que d'en dépendre
// implicitement, quel que soit l'appelant. _bingoEnsureSeasonLoaded est un no-op si déjà chargé.
// opts.fromIndex : appel du listener d'index Bingo (renommage ailleurs, preset, soirée en cours…) —
// les grilles ne sont alors reconstruites que si ce qu'elles affichent a changé (cf _bingoGridRenderKey).
async function _applyPrefsAndRender(opts) {
  // Valider que le dossier actif existe toujours
  if (_localActiveFolderId) {
    const exists = findFolderById(state.folders, _localActiveFolderId);
    // Un dossier archivé reste ouvrable (l'archivage n'est qu'un état, cf archiveFolder).
    if (!exists) {
      const nonArchived = [];
      function collectNonArchived(folders) {
        if (!folders) return;
        for (let f of folders) {
          if (!f.archived) nonArchived.push(f);
          collectNonArchived(f.folders);
        }
      }
      collectNonArchived(state.folders);
      _localActiveFolderId = nonArchived.length > 0 ? nonArchived[0].id : (state.folders[0]?.id || null);
    }
  }
  // Contenu lourd (grilles/éléments) chargé seulement si la page Bingo est affichée — sinon laissé à
  // la charge de _bingoLoadActivePageContent(), déclenché quand l'utilisateur navigue vers Bingo (cf _switchPage).
  if (_currentPage === 'bingo') {
    if (_localActiveFolderId) await _bingoEnsureSeasonLoaded(_localActiveFolderId);
    _bingoUpdateActiveSeasonSubscription();
  }
  // Charger les grilles sélectionnées pour le dossier actif
  const folder = activeFolder();
  if (folder) {
    const hasSavedSelection = folder.id in _selectedGridsByFolder;
    _selectedGridIds = loadLocalSelectedGridsForFolder(folder.id);
    // Sélectionner toutes les grilles non archivées s'il n'y a jamais eu de sélection sauvegardée
    if (_selectedGridIds.length === 0 && !hasSavedSelection) {
      _selectedGridIds = (folder.grids || []).filter(g => !g.archived).map(g => g.id);
    }
  }
  // renderGrid() lit gx.grid (tableau de cellules) —
  // absent tant que le dossier n'est pas chargé en lourd (index seul, cf _bingoIndexFolder). Ne
  // rendre ici que si ce contenu a bien été chargé ci-dessus ; sinon _bingoLoadActivePageContent()
  // s'en charge au moment où l'utilisateur navigue réellement vers Bingo (cf _switchPage).
  if (_currentPage === 'bingo') {
    renderAllFolders();
    renderElements();
    renderGridsList();
    let gridUnchanged = false;
    if (opts && opts.fromIndex && _bingoLastGridRenderKey !== null) {
      getVisibleGrids(); // même nettoyage de _selectedGridIds que renderGrid() avant de calculer l'empreinte
      gridUnchanged = _bingoGridRenderKey() === _bingoLastGridRenderKey;
    }
    if (!gridUnchanged) renderGrid();
  }
  setTimeout(setBingoReadyForEffect, 0);
  renderCurrentEventButton();
  // Appliquer les prefs tierlist aux controls UI
  if (_tlLocalShowLabels !== null) _tlUpdateShowLabelsBtn(_tlLocalShowLabels);
  if (_tlLocalUnplacedShowLabels !== null) _tlUpdateUnplacedShowLabelsBtn(_tlLocalUnplacedShowLabels);
  if (_tlLocalImgSize    !== null) {
    _tlLocalImgSize = _tlClampImgSize(_tlLocalImgSize);
    tlImgSizeSlider.value = _tlLocalImgSize;
    const tlImgSizeValueInputEl = document.getElementById('tl-img-size-value-input');
    if (tlImgSizeValueInputEl) tlImgSizeValueInputEl.value = _tlLocalImgSize;
  }
  if (_tlLocalUnplacedImgSize !== null && tlUnplacedImgSizeSlider) {
    _tlLocalUnplacedImgSize = _tlClampImgSize(_tlLocalUnplacedImgSize);
    tlUnplacedImgSizeSlider.value = _tlLocalUnplacedImgSize;
    const tlUnplacedImgSizeValueInputEl = document.getElementById('tl-unplaced-img-size-value-input');
    if (tlUnplacedImgSizeValueInputEl) tlUnplacedImgSizeValueInputEl.value = _tlLocalUnplacedImgSize;
  }
  if (_tlLocalSplit !== null) {
    _tlLocalSplit = Math.max(TL_SPLIT_MIN, Math.min(TL_SPLIT_MAX, _tlLocalSplit));
    document.documentElement.style.setProperty('--tl-split', _tlLocalSplit);
  }
  // Re-render la Tier List avec la bonne tierlist active (seulement si elle est affichée). Pas sur un
  // simple changement de l'index Bingo une fois les prefs appliquées : rien de la Tier List n'en
  // dépend hormis le bouton soirée en cours, déjà rafraîchi plus haut (un rendu complet ici
  // détruisait un renommage de tier en cours).
  if (!(opts && opts.fromIndex && _prefsAppliedOnce)) _tlRenderIfVisible();
  if (_currentPage === 'folders' && typeof _renderFoldersPage === 'function') _renderFoldersPage();
  _prefsAppliedOnce = true;
  _openCurrentEventAtStartupIfNeeded();
}

// Rattrape le chargement du contenu lourd Bingo (saison du dossier actif) quand l'utilisateur
// navigue vers la page Bingo après être arrivé ailleurs (accueil…) sans qu'il ait été chargé —
// _bingoEnsureSeasonLoaded/_bingoUpdateActiveSeasonSubscription sont des no-op si déjà fait.
async function _bingoLoadActivePageContent() {
  if (_localActiveFolderId) await _bingoEnsureSeasonLoaded(_localActiveFolderId);
  _bingoUpdateActiveSeasonSubscription();
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
}

// Équivalent tierlist de _bingoLoadActivePageContent ci-dessus.
async function _tlLoadActivePageContent() {
  _tlUpdateActiveGroupSubscription();
  const activeTl = tlState.tierlists.find(t => t.id === _tlLocalActiveTierlistId);
  if (activeTl) await _tlEnsureGroupLoaded(_tlGroupRoot(activeTl).id);
  if (typeof tlRender === 'function') tlRender();
}

// ──────────────────────────────────────────────
// État global Bingo
// ──────────────────────────────────────────────

// Préférences visuelles — stockées dans Firebase /users/{uid}/prefs
let _localShowNewBadge = true;

function _saveLocalActiveFolderId(id) { saveUserPrefs({ activeFolderId: id || null }); }


function saveLocalShowNewBadge(shown) {
  _localShowNewBadge = !!shown;
  saveUserPrefs({ showNewBadge: _localShowNewBadge });
}

// IDs des grilles sélectionnées (affichées simultanément, nombre illimité)
// Stocké par dossier : { [folderId]: [gridId, ...] }
let _selectedGridIds = [];
let _selectedGridsByFolder = {};
// Nombre maximum de grilles affichées simultanément (au-delà : tronqué à la sauvegarde et à
// l'affichage, cases à cocher du menu Grilles désactivées une fois la limite atteinte).
const MAX_VISIBLE_GRIDS = 3;

const _EMPTY_SELECTION = '__empty__';

function saveLocalSelectedGrids(ids) {
  _selectedGridIds = ids.slice(0, MAX_VISIBLE_GRIDS);
  const folder = activeFolder();
  if (folder) {
    // Firebase supprime les tableaux vides — on stocke un marqueur pour distinguer
    // "pas de sélection sauvegardée" de "sélection vide intentionnelle"
    _selectedGridsByFolder[folder.id] = _selectedGridIds.length > 0 ? _selectedGridIds.slice() : [_EMPTY_SELECTION];
  }
  saveUserPrefs({ selectedGrids: _selectedGridsByFolder });
}

function loadLocalSelectedGridsForFolder(folderId) {
  const saved = _selectedGridsByFolder[folderId];
  if (!saved) return [];
  if (Array.isArray(saved) && saved.length === 1 && saved[0] === _EMPTY_SELECTION) return [];
  return saved.slice();
}

// Grille principale : propre à chaque utilisateur (prefs Firebase par uid), pas au dossier partagé
// — chaque utilisateur peut définir une grille principale différente sur le même dossier-bingo.
// Stocké par dossier : { [folderId]: gridId }
let _mainGridByFolder = {};

// Préférences "grille favorite" (= grille principale) — modal Préférences :
// _localFavGridTitle : titre de grille mis en favori par défaut dans chaque bingo ('' = aucun).
// La favorite est toujours à gauche des autres grilles (imposé à tous, 2026-12-02 : plus de réglage).
// Un choix explicite (étoile) dans un dossier prime toujours sur le titre par défaut ; retirer l'étoile
// stocke _MAIN_GRID_NONE (et non une suppression), sinon le titre par défaut la remettrait aussitôt.
let _localFavGridTitle = '';
const _MAIN_GRID_NONE = '__none__';

function _normalizeGridTitle(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

// Recherche : ignore majuscules ET accents ("eleve" trouve "Élève"). Appliquer au texte cherché ET au texte saisi.
function _searchNorm(str) {
  return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function _defaultFavGridId(folderId) {
  const wanted = _normalizeGridTitle(_localFavGridTitle);
  if (!wanted) return null;
  const folder = findFolderById(state.folders, folderId);
  const match = (folder?.grids || []).find(gx => !gx.archived && _normalizeGridTitle(gx.title || gx.name) === wanted);
  return match ? match.id : null;
}

function getMainGridId(folderId) {
  const explicit = _mainGridByFolder[folderId];
  if (explicit) return explicit === _MAIN_GRID_NONE ? null : explicit;
  return _defaultFavGridId(folderId);
}

function setMainGridId(folderId, gridId) {
  if (gridId) _mainGridByFolder[folderId] = gridId;
  else delete _mainGridByFolder[folderId];
  saveUserPrefs({ mainGridByFolder: _mainGridByFolder });
}

// Compose le nom affiché d'un dossier numéroté (saison/épisode) : "S01" ou "S01 La Guerre des Chefs"
// (numéro toujours affiché sur 2 chiffres minimum : 01, 02, ... 10, 11...).
// numbering.subtitle est conservé (à part de folder.name) pour pouvoir reformater le nom lors d'une
// duplication (auto-incrément du numéro en gardant le même sous-titre si aucun nouveau n'est fourni).
// numbering.label : texte affiché avant le numéro, choisi dans la modal (espaces gardés tels quels) —
// absent sur les anciens dossiers, qui retombent sur "S"/"Ep".
function _defaultNumberingLabel(type) { return type === 'episode' ? 'Ep' : 'S'; }
function formatNumberedFolderName(numbering) {
  const prefix = typeof numbering.label === 'string' ? numbering.label : _defaultNumberingLabel(numbering.type);
  const base = prefix + String(numbering.number).padStart(2, '0');
  return numbering.subtitle ? `${base} ${numbering.subtitle}` : base;
}

function defaultFolder(name, withGrid = false, numbering = null, type = 'folder') {
  const now = Date.now();
  const folder = {
    id: uid(),
    name,
    type,             // 'folder' (conteneur, sous-dossiers/bingos uniquement) ou 'bingo' (grilles uniquement)
    archived: false,
    locked: false,
    elements: [],
    archivedElementIds: [],
    persistentCheckedIds: [],
    folders: [],      // sous-dossiers
    grids: [],        // grilles directes
    children: [],     // références ordonnées
    createdAt: now,
    updatedAt: now,
    numbering: numbering || null   // { type: 'season'|'episode', number: N } ou null
  };
  if (withGrid) {
    const g = defaultGrid('Grille');
    folder.grids = [g];
    folder.children = [{ type: 'grid', id: g.id }];
  }
  return folder;
}

function defaultGrid(name) {
  return { id: uid(), name, gridSize: 4, grid: [], archived: false, hidden: false, title: '', textColor: '' };
}

// Backfill récursif de folder.type ('folder' conteneur / 'bingo' feuille) pour les dossiers
// migrés depuis un format antérieur qui n'avait pas encore ce champ. Idempotent : ne touche
// jamais un dossier qui a déjà un type explicite (cf createFolder, qui le fixe définitivement
// à la création). Un dossier avec des grilles devient 'bingo', sinon 'folder'.
function _bingoBackfillFolderTypes(foldersArray) {
  (foldersArray || []).forEach(f => {
    if (!f.type) f.type = (f.grids && f.grids.length > 0) ? 'bingo' : 'folder';
    _bingoBackfillFolderTypes(f.folders);
  });
}

function migrateState(raw) {
  if (!raw) return null;

  // Si on a déjà des dossiers, c'est du nouveau format
  if (raw.folders) {
    if (!Array.isArray(raw.elementPresets)) raw.elementPresets = [];
    _bingoBackfillFolderTypes(raw.folders);
    return raw;
  }

  // Ancien format v1 : { elements, grids, activeGridId }
  if (raw.elements && raw.grids && !raw.themes) {
    const grids = raw.grids || [];
    const folder = defaultFolder('Soirée 1', false, null, grids.length > 0 ? 'bingo' : 'folder');
    folder.elements = raw.elements || [];
    folder.grids = grids;
    folder.children = grids.map(g => ({ type: 'grid', id: g.id }));
    return { folders: [folder], trash: [] };
  }

  if (!raw.themes || raw.themes.length === 0) return null;

  // Supprimer cellFont/cellFontScale des thèmes (désormais local)
  raw.themes.forEach(t => {
    delete t.cellFont;
    delete t.cellFontScale;
    if (t.locked === undefined) t.locked = false;

    // Migration : si le thème n'a pas encore de sous-thèmes, créer un sous-thème par défaut
    // avec les grilles existantes
    if (!t.subthemes || t.subthemes.length === 0) {
      const sub = defaultSubtheme('Principal');
      sub.grids = t.grids || [];
      sub.activeGridId = t.activeGridId || null;
      t.subthemes = [sub];
      t.activeSubthemeId = sub.id;
      t.grids = [];
      t.activeGridId = null;
    } else {
      t.subthemes.forEach(s => {
        if (s.archived === undefined) s.archived = false;
        if (!s.grids) s.grids = [];
        if (!s.activeGridId) s.activeGridId = null;
        if (!s.archivedElementIds) s.archivedElementIds = [];
        s.grids.forEach(g => {
          if (g.archived === undefined) g.archived = false;
          if (g.hidden === undefined) g.hidden = false;
          if (g.title === undefined) g.title = '';
          if (g.locked === undefined) g.locked = false;
          if (g.textColor === undefined) g.textColor = '';
        });
      });
    }

    // Normaliser les grilles dans chaque sous-thème
    t.subthemes.forEach(s => {
      s.grids.forEach(g => {
        if (g.archived === undefined) g.archived = false;
        if (g.hidden === undefined) g.hidden = false;
        if (g.title === undefined) g.title = '';
        if (g.locked === undefined) g.locked = false;
        if (g.textColor === undefined) g.textColor = '';
        // Migration : s'assurer que le tableau de cases est toujours de taille MAX_SIZE²
        // pour permettre la restauration des cases lors d'un ré-agrandissement
        if (!g.grid) g.grid = [];
        while (g.grid.length < 25) g.grid.push({ elementId: null, checked: false, color: null });
        g.grid.forEach(cell => {
          if (cell.color === undefined) cell.color = null;
        });
      });
    });
  });

  // Supprimer activeThemeId de Firebase (il est désormais local)
  delete raw.activeThemeId;

  // Migration : éléments archivés au niveau du thème → au niveau du sous-thème (principal)
  raw.themes.forEach(t => {
    if (t.elements && Array.isArray(t.elements)) {
      const archivedElemIds = t.elements
        .filter(el => el.archived === true)
        .map(el => el.id);

      if (archivedElemIds.length > 0 && t.subthemes && t.subthemes.length > 0) {
        // Migrer les archives vers le premier sous-thème (Principal)
        const firstSub = t.subthemes[0];
        if (!firstSub.archivedElementIds) firstSub.archivedElementIds = [];
        archivedElemIds.forEach(id => {
          if (!firstSub.archivedElementIds.includes(id)) {
            firstSub.archivedElementIds.push(id);
          }
        });
      }

      // Supprimer le flag archived des éléments (il est maintenant par sous-thème)
      t.elements.forEach(el => {
        delete el.archived;
      });
    }
  });

  // Initialiser la corbeille si absente
  if (!raw.trash) raw.trash = [];

  // ─────────────────────────────────────────────────────────────
  // MIGRATION v3→v4 : thèmes/sous-thèmes → dossiers imbriqués
  // ─────────────────────────────────────────────────────────────
  if (raw.themes && !raw.folders) {
    const newFolders = [];
    raw.themes.forEach(theme => {
      // Créer un dossier racine par thème
      const rootFolder = {
        id: theme.id,
        name: theme.name,
        type: 'folder',   // dossier racine par thème : toujours conteneur (grids vides ci-dessous)
        archived: theme.archived || false,
        locked: theme.locked || false,
        elements: theme.elements || [],
        archivedElementIds: [],
        folders: [],      // sous-dossiers
        grids: [],        // grilles directes (vides au niveau racine)
        children: []      // références ordonnées des enfants
      };

      // Convertir les sous-thèmes en sous-dossiers
      if (theme.subthemes && theme.subthemes.length > 0) {
        rootFolder.folders = theme.subthemes.map(sub => {
          const subfolder = {
            id: sub.id,
            name: sub.name,
            type: (sub.grids || []).length > 0 ? 'bingo' : 'folder',
            archived: sub.archived || false,
            locked: false,
            elements: JSON.parse(JSON.stringify(theme.elements || [])),
            archivedElementIds: sub.archivedElementIds || [],
            folders: [],    // aucun sous-sous-dossier
            grids: sub.grids || [],
            children: (sub.grids || []).map(g => ({ type: 'grid', id: g.id }))
          };
          return subfolder;
        });
        rootFolder.children = rootFolder.folders.map(f => ({ type: 'folder', id: f.id }));
      }

      newFolders.push(rootFolder);
    });

    raw.folders = newFolders;
    delete raw.themes;
  }

  if (!Array.isArray(raw.elementPresets)) raw.elementPresets = [];

  return raw;
}

let state = initState();
let _bingoRemoteUpdate = false;
let _firebaseReady = false;
// true dès que le premier snapshot de tierlist/index est arrivé — avant ça, tlState.tierlists est
// encore vide par absence de données (pas par absence réelle), donc un id introuvable ne veut pas
// dire "supprimé" (cf renderCurrentEventButton/_homeRenderHero, qui ne doivent pas nettoyer
// currentEventTierlistId sur un faux négatif dû à cette course entre les deux index Firebase).
let _tlIndexReady = false;
let _prefsReady    = false;
let _startupCeDone = false;     // cf _openCurrentEventAtStartupIfNeeded
let _prefsAppliedOnce = false;  // _applyPrefsAndRender terminée au moins une fois (awaits compris)
// activeFolderId est chargé depuis Firebase /users/{uid}/prefs
let _localActiveFolderId   = null;
// Dossier actuellement ouvert dans le panneau Dossiers (null = racine) — indépendant de
// _localActiveFolderId : naviguer dans le panneau ne doit pas changer
// le dossier bingo actif tant qu'on n'a pas explicitement "ouvert" un dossier-bingo.
let _foldersNavFolderId = null;
// Bouton "Création" (page Bingo) ouvert ? Remplace l'ancien système de cadenas (t.locked/g.locked,
// désormais ignorés) : grilles modifiables uniquement Création ouvert. À l'arrivée sur un bingo
// (chargement ou changement), ouvert seulement s'il reste une grille affichée à générer (cf renderGrid),
// et impossible à quitter tant que c'est le cas (cf updateCreationButton).
let _bingoCreationOpen = false;
let _bingoCreationAutoCheckedId = null; // bingo pour lequel l'ouverture automatique a déjà été évaluée
function _bingoEditLocked() { return !_bingoCreationOpen; }

function initState() {
  return { folders: [], trash: [], currentEventFolderId: null, currentEventTierlistId: null, elementPresets: [], elementPresetFolders: [] };
}

// ──────────────────────────────────────────────
// Accesseurs et utilitaires dossiers
// ──────────────────────────────────────────────

function findFolderById(folders, id) {
  if (!folders) return null;
  for (let folder of folders) {
    if (folder.id === id) return folder;
    const found = findFolderById(folder.folders, id);
    if (found) return found;
  }
  return null;
}

function findParentFolder(folders, id) {
  if (!folders) return null;
  for (let folder of folders) {
    // Vérifier si id est un sous-dossier
    if (folder.folders && folder.folders.find(f => f.id === id)) return folder;
    // Vérifier si id est une grille directe
    if (folder.grids && folder.grids.find(g => g.id === id)) return folder;
    // Chercher récursivement
    const found = findParentFolder(folder.folders, id);
    if (found) return found;
  }
  return null;
}

function getFolderPath(folders, id) {
  const path = [];
  let current = findFolderById(folders, id);
  while (current) {
    path.unshift(current);
    current = findParentFolder(folders, current.id);
  }
  return path;
}

function activeFolder() {
  if (!state.folders) return null;
  return findFolderById(state.folders, _localActiveFolderId) || null;
}

function activeGrid() {
  const f = activeFolder();
  if (!f) return null;
  return _selectedGridIds.length > 0
    ? f.grids.find(g => g.id === _selectedGridIds[0]) || null
    : null;
}

// ──────────────────────────────────────────────
// Shims de compatibilité (ancienne API → dossiers)
// activeTheme() : dossier racine du dossier actif (remonte jusqu'à la racine)
// activeSubtheme() : le dossier actif lui-même (peut être sous-dossier)
// ──────────────────────────────────────────────
function _findRootFolder(folderId) {
  if (!folderId || !state.folders) return null;
  // Si c'est directement dans state.folders, c'est la racine
  const direct = state.folders.find(f => f.id === folderId);
  if (direct) return direct;
  // Sinon, chercher la racine qui contient ce dossier
  for (const root of state.folders) {
    if (findFolderById(root.folders, folderId)) return root;
  }
  return null;
}

function activeTheme() {
  // Dans la nouvelle structure, "thème" = dossier racine du dossier actif
  // Les éléments sont sur le dossier racine
  const f = activeFolder();
  if (!f) return null;
  return _findRootFolder(f.id) || f;
}

function activeSubtheme() {
  // "sous-thème" = le dossier actif lui-même (contient les grilles et archivedElementIds)
  return activeFolder();
}

// État de la soirée en cours, recalculé par renderCurrentEventButton() et lu par les boutons qui
// l'affichent (_updateBingoHeroCeBtn) : une soirée valide existe (_ceShown),
// son chemin complet (_ceLabel), et si c'est déjà elle qui est affichée (_ceHere).
let _ceShown = false;
let _ceLabel = '';
let _ceHere = false;

function renderCurrentEventButton() {
  // Priorité : tierlist active > bingo actif
  const ceTl = state.currentEventTierlistId;
  if (ceTl) {
    const tl = (typeof tlState !== 'undefined' ? tlState.tierlists || [] : []).find(t => t.id === ceTl && !t.archived);
    if (tl) {
      _ceShown = true;
      // Remonter le chemin du dossier si la TL est dans un dossier
      const parts = ['Tier list'];
      if (tl.folderId && typeof tlState !== 'undefined') {
        const folderParts = [];
        let current = (tlState.folders || []).find(f => f.id === tl.folderId);
        while (current) {
          folderParts.unshift(current.name);
          current = (tlState.folders || []).find(f => f.id === current.parentId);
        }
        parts.push(...folderParts);
      }
      parts.push(tl.name);
      _ceLabel = parts.join(' \\ ');
      // "Déjà affichée" = n'importe quel membre du groupe en cours (le template OU une de ses listes).
      const onTlPage = document.getElementById('page-tierlist')?.classList.contains('active');
      const shownTl = onTlPage && typeof tlActiveTierlist === 'function' ? tlActiveTierlist() : null;
      _ceHere = !!(shownTl && _tlGroupRoot(shownTl).id === _tlGroupRoot(tl).id);
      _updateBingoHeroCeBtn();
      return;
    }
    if (!_tlIndexReady) {
      // L'index tierlist n'est pas encore arrivé (course avec l'index bingo, qui déclenche aussi ce
      // rendu) : tl introuvable ne veut PAS dire "supprimée" ici — ne rien nettoyer, réessayer au
      // prochain rendu (déclenché par l'arrivée de l'index tierlist, cf _tlStartTierlistListeners).
      _ceShown = false;
      _updateBingoHeroCeBtn();
      return;
    }
    // TL introuvable ou archivée (index tierlist bien chargé) — nettoyer
    state.currentEventTierlistId = null;
    _bingoSaveIndex();
  }

  const cef = state.currentEventFolderId;
  const folder = cef ? findFolderById(state.folders, cef) : null;
  if (!folder) { _ceShown = false; _updateBingoHeroCeBtn(); return; }
  _ceShown = true;
  _ceLabel = 'Bingo \\ ' + getFolderPath(state.folders, cef).map(f => f.name).join(' \\ ');
  const onBingoPage = document.getElementById('page-bingo')?.classList.contains('active');
  _ceHere = !!(onBingoPage && _localActiveFolderId === cef);
  _updateBingoHeroCeBtn();
}

// Va sur la soirée en cours (gros boutons des pages Dossiers, Bingo et Tier List). Soirée = template :
// menu sous le bouton cliqué pour choisir le template, une de ses listes ou en créer une nouvelle.
function _goToCurrentEvent(e) {
  if (state.currentEventTierlistId) {
    const ceTl = tlState.tierlists.find(t => t.id === state.currentEventTierlistId && !t.archived);
    const root = ceTl ? _tlGroupRoot(ceTl) : null;
    if (root && root.isTemplate && e && e.currentTarget) {
      e.stopPropagation();
      _tlOpenCeChoiceMenu(e.currentTarget, root);
      return;
    }
    _tlGoToTierlistFromAnyPage(state.currentEventTierlistId);
  } else if (state.currentEventFolderId) {
    // Navigation directe sans toggle. Bingo actif posé AVANT le changement de page : _switchPage
    // charge son contenu puis fait le rendu (un seul, après chargement).
    _localActiveFolderId = state.currentEventFolderId;
    _saveLocalActiveFolderId(state.currentEventFolderId);
    const folder = findFolderById(state.folders, state.currentEventFolderId);
    _selectedGridIds = folder?.grids?.filter(g => !g.archived).map(g => g.id) || [];
    saveLocalSelectedGrids(_selectedGridIds);
    if (window._switchPage) window._switchPage('bingo');
  }
}

// Gros bouton soirée en cours des pages Bingo et Tier List, à droite de Chemin (et Liste) : visible
// seulement si une soirée est en cours ET que ce n'est pas celle affichée (état calculé juste avant par
// renderCurrentEventButton ; _ceHere ne vaut true que sur la page affichée, l'autre bouton est caché avec elle).
function _updateBingoHeroCeBtn() {
  const show = _ceShown && !_ceHere;
  [['bingo-hero-current-event', 'bingo-hero-ce-label'], ['tl-hero-current-event', 'tl-hero-ce-label']].forEach(([btnId, lblId]) => {
    const heroBtn = document.getElementById(btnId);
    if (!heroBtn) return;
    heroBtn.style.display = show ? 'inline-flex' : 'none';
    const lbl = document.getElementById(lblId);
    if (show && lbl) lbl.textContent = _ceLabel;
  });
}
document.getElementById('bingo-hero-current-event')?.addEventListener('click', _goToCurrentEvent);
document.getElementById('tl-hero-current-event')?.addEventListener('click', _goToCurrentEvent);

// Ouvre une liste (ou un template) Tier List depuis n'importe quelle page : liste active posée AVANT le
// changement de page, pour que _switchPage charge son groupe puis fasse le rendu (_tlLoadActivePageContent).
function _tlGoToTierlistFromAnyPage(id) {
  const tl = tlState.tierlists.find(t => t.id === id);
  const root = tl ? _tlGroupRoot(tl) : null;
  if (root && root.folderId) _tlExpandFolderAncestors(root.folderId);
  _tlLocalActiveTierlistId = id;
  _tlLocalNoSelection = false;
  saveUserPrefs({ activePage: 'tierlist', tlActiveTierlistId: id, tlNoSelection: false });
  if (window._switchPage) window._switchPage('tierlist');
}

// Menu de la soirée en cours quand c'est un template (sous le gros bouton cliqué) : le template, ses
// listes (template affiché "(Template)", son nom est déjà sur le bouton), puis une barre de texte pour
// créer une nouvelle liste (Entrée = créer et l'ouvrir).
// Re-clic sur le même bouton = fermer.
// Même menu au clic sur un template (cadre Dossiers, "Templates à venir", menu Chemin Tier List) : sous la
// ligne cliquée, ou à côté du menu Chemin quand la ligne en fait partie (sous-menu, cf _tlMakeCtxMenu).
function _tlOpenCeChoiceMenu(anchorBtn, root) {
  if (_tlActiveCtxMenu && _tlActiveCtxMenu._ceAnchor === anchorBtn && _tlActiveCtxMenu.isConnected) {
    _tlActiveCtxMenu._close();
    return;
  }
  const { menu, addItem, addSep, close } = _tlMakeCtxMenu(anchorBtn, null);
  menu._ceAnchor = anchorBtn;
  addItem('scroll', '(Template)', false, () => _tlGoToTierlistFromAnyPage(root.id));
  const members = tlState.tierlists.filter(t => !t.archived && t.templateId === root.id);
  members.forEach(m => addItem('scroll-text', m.name, false, () => _tlGoToTierlistFromAnyPage(m.id)));
  addSep();
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'tl-ce-new-input';
  input.placeholder = 'Nouvelle tier list…';
  // Clic dans la barre : ne doit pas remonter au document (qui fermerait le menu).
  input.addEventListener('click', ev => ev.stopPropagation());
  input.addEventListener('keydown', async ev => {
    if (ev.key !== 'Enter') return;
    const name = input.value.trim();
    if (!name) return;
    close();
    // Le template doit être chargé en entier (tiers, non placés) avant d'en générer une liste.
    await _tlEnsureGroupLoaded(root.id);
    const created = _tlCreateFromTemplate(root.id, name);
    if (!created) return;
    tlSave(root.id);
    _tlGoToTierlistFromAnyPage(created.id);
  });
  menu.appendChild(input);
  if (!anchorBtn.closest('.path-menu')) _positionMenuBelow(menu, anchorBtn);
  setTimeout(() => input.focus(), 0);
}

function setCurrentEventFolder(id) {
  if (state.currentEventFolderId === id) {
    state.currentEventFolderId = null;
  } else {
    state.currentEventFolderId = id;
    state.currentEventTierlistId = null; // exclusif
  }
  _bingoSaveIndex();
  renderCurrentEventButton();
  renderFoldersPanelTree();
}

let _pendingCurrentEventFolderId = null;

// Définir / retirer la soirée en cours : immédiat, sans confirmation (demandé 2026-11-30).
function confirmSetCurrentEventFolder(id) {
  setCurrentEventFolder(id);
}

function setCurrentEventTierlist(id) {
  if (state.currentEventTierlistId === id) {
    state.currentEventTierlistId = null;
  } else {
    state.currentEventTierlistId = id;
    state.currentEventFolderId = null; // exclusif
  }
  _bingoSaveIndex();
  renderCurrentEventButton();
  if (typeof renderFoldersPanelTree === 'function') renderFoldersPanelTree();
}

let _pendingCurrentEventTierlistId = null;

function confirmSetCurrentEventTierlist(id) {
  // Une tierlist membre d'un groupe (générée depuis un template) doit toujours définir
  // le template racine comme soirée en cours, jamais une tierlist individuelle du groupe.
  const tlRaw = (tlState.tierlists || []).find(t => t.id === id);
  const root = tlRaw && typeof _tlGroupRoot === 'function' ? _tlGroupRoot(tlRaw) : tlRaw;
  const targetId = root ? root.id : id;
  // Définir / retirer : immédiat, sans confirmation (demandé 2026-11-30).
  setCurrentEventTierlist(targetId);
}

function defaultSubtheme(name, withGrid = false) {
  const sub = {
    id: uid(),
    name,
    archived: false,
    locked: false,
    elements: [],
    archivedElementIds: [],
    folders: [],
    grids: [],
    children: []
  };
  if (withGrid) {
    const g = defaultGrid('Grille');
    sub.grids = [g];
    sub.children = [{ type: 'grid', id: g.id }];
  }
  return sub;
}

// ──────────────────────────────────────────────
// CRUD Dossiers
// ──────────────────────────────────────────────

// keepActive : création depuis la page Dossiers — le dossier actif côté Bingo (et sa sélection de
// grilles) ne change pas, seul l'arbre de la page Dossiers est re-rendu.
// Retourne le dossier créé (jamais activeFolder(), qui vaut le parent quand parentId est fourni).
function createFolder(name, parentId = null, numbering = null, type = 'folder', keepActive = false) {
  const folder = defaultFolder(name, false, numbering, type);
  // Créer dans un dossier archivé le désarchive (avec ses parents archivés) ; sauvé avec l'index plus bas.
  if (parentId) _unarchiveFolderChain(parentId);
  if (keepActive) {
    if (!parentId) {
      if (!state.folders) state.folders = [];
      state.folders.push(folder);
    } else {
      const parent = findFolderById(state.folders, parentId);
      if (!parent) return null;
      if (!parent.folders) parent.folders = [];
      parent.folders.push(folder);
      if (!parent.children) parent.children = [];
      parent.children.push({ type: 'folder', id: folder.id });
      touchFolderChain(parentId);
    }
    _bingoSaveIndex();
    renderAllFolders();
    return folder;
  }
  if (!parentId) {
    // Dossier racine
    if (!state.folders) state.folders = [];
    state.folders.push(folder);
    _localActiveFolderId = folder.folders[0]?.id || folder.id;
    _saveLocalActiveFolderId(_localActiveFolderId);
  } else {
    // Dossier enfant
    const parent = findFolderById(state.folders, parentId);
    if (!parent) return null;
    if (!parent.folders) parent.folders = [];
    parent.folders.push(folder);
    if (!parent.children) parent.children = [];
    parent.children.push({ type: 'folder', id: folder.id });
    // Rester sur le parent pour voir le nouveau dossier apparaître dans la liste
    _localActiveFolderId = parentId;
    _saveLocalActiveFolderId(parentId);
    touchFolderChain(parentId);
  }
  const newActive = activeFolder();
  _selectedGridIds = newActive?.grids?.[0] ? [newActive.grids[0].id] : [];
  saveLocalSelectedGrids(_selectedGridIds);
  // Le type ('folder'/'bingo') est désormais explicite dès la création (paramètre type), mais un
  // dossier neuf n'a jamais encore de grilles à cet instant (defaultFolder(name, false, ...)) —
  // même un dossier type='bingo' reçoit sa première grille juste après via createGrid (cf
  // confirmNewTheme/_homeNewGridAfterFolder) — donc rien à écrire dans bingo/data ici, l'index seul
  // suffit (Pattern 2/3a).
  _bingoSaveIndex();
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
  return folder;
}

// async : activer un dossier-bingo doit charger son contenu lourd (et celui de ses frères-épisodes
// pour NEW/Stats) AVANT de rendre l'UI qui en dépend — cf plan §2 "Déclenchement". Ne fait jamais
// d'écriture (aucun saveState/_bingoSave* dans cette chaîne), uniquement lecture + fusion mémoire.
async function switchFolder(id) {
  // Changer de bingo referme "Création" ; renderGrid() le rouvre s'il reste une grille à générer.
  _setBingoCreationOpen(false, false);
  _bingoCreationAutoCheckedId = null;
  if (_localActiveFolderId === id || !id) { // !id : Racine (choisie dans le menu Chemin)
    _localActiveFolderId = null;
    _saveLocalActiveFolderId(null);
    _selectedGridIds = [];
    _bingoUpdateActiveSeasonSubscription();
    renderAllFolders();
    renderElements();
    renderGridsList();
    renderGrid();
    return;
  }
  _localActiveFolderId = id;
  _saveLocalActiveFolderId(id);
  await _bingoEnsureSeasonLoaded(id);
  _bingoUpdateActiveSeasonSubscription();
  const hasSavedSelection = id in _selectedGridsByFolder;
  _selectedGridIds = loadLocalSelectedGridsForFolder(id);
  if (_selectedGridIds.length === 0 && !hasSavedSelection) {
    const f = findFolderById(state.folders, id);
    if (f) {
      _selectedGridIds = (f.grids || []).filter(g => !g.archived).map(g => g.id);
    }
  }
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
}

// async : le snapshot poussé en corbeille (trashPush) doit contenir le contenu lourd complet du
// dossier ET de tous ses descendants bingo — sans ça une restauration ultérieure perdrait
// elements/grids si le dossier n'était pas déjà chargé en mémoire (plan §3, pattern 3d).
async function deleteFolder(id) {
  const folder = findFolderById(state.folders, id);
  if (folder) await _bingoEnsureFoldersLoaded(_collectBingoFolderIds(folder));
  const folderForSnapshot = findFolderById(state.folders, id); // re-résoudre après l'await
  if (folderForSnapshot) await trashPush({ type: 'folder', data: JSON.parse(JSON.stringify(folderForSnapshot)) });
  const parent = findParentFolder(state.folders, id);
  if (parent) {
    parent.folders = (parent.folders || []).filter(f => f.id !== id);
    parent.children = (parent.children || []).filter(c => c.id !== id);
    touchFolderChain(parent.id);
  } else {
    state.folders = (state.folders || []).filter(f => f.id !== id);
  }
  if (_localActiveFolderId === id) {
    const all = [];
    function collect(folders) { if (!folders) return; for (const f of folders) { if (!f.archived) all.push(f); collect(f.folders); } }
    collect(state.folders);
    _localActiveFolderId = all[0]?.id || null;
    _saveLocalActiveFolderId(_localActiveFolderId);
    _selectedGridIds = [];
    // Contrairement à switchFolder, on vient de changer le dossier actif sans passer par lui —
    // sans ce chargement explicite, le nouveau dossier actif resterait allégé (métadonnées
    // d'index seules) et sa grille s'afficherait vide tant qu'aucune autre action ne le charge.
    if (_localActiveFolderId) {
      await _bingoEnsureSeasonLoaded(_localActiveFolderId);
      _bingoUpdateActiveSeasonSubscription();
    }
  }
  // Ordre important (cf plan §3d) : la corbeille D'ABORD, l'index ENSUITE — pour ne jamais perdre la
  // trace du dossier supprimé si la 2e écriture échouait entre les deux. Les noeuds bingo/data/<id>
  // des dossiers-bingo supprimés ne sont pas explicitement effacés (coût faible, laissés en place).
  _bingoSaveTrash();
  _bingoSaveIndex();
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
}

// Archiver / Désarchiver un dossier ou un bingo (menu d'options). Simple état (folder.archived, champ
// d'index) : ligne affichée en grisé, absente de "Bingos à venir". Archiver archive aussi tous ses
// sous-dossiers/bingos, et retire la soirée en cours si elle en fait partie ; désarchiver désarchive
// lui et ses dossiers parents archivés, mais pas son contenu (choix de l'utilisateur). Ne touche ni
// aux grilles, ni au dossier actif, ni à la date de modification — aucun noeud bingo/data/<id> à réécrire.
// Les dossiers sans plus aucun élément non archivé s'archivent ensuite tout seuls (_bingoAutoArchiveFolders).
function archiveFolder(id) {
  const folder = findFolderById(state.folders, id);
  if (!folder) return;
  if (folder.archived) {
    _unarchiveFolderChain(id);
  } else {
    const archiveAll = f => { f.archived = true; (f.folders || []).forEach(archiveAll); };
    archiveAll(folder);
    if (state.currentEventFolderId && findFolderById([folder], state.currentEventFolderId)) state.currentEventFolderId = null;
  }
  _bingoSaveIndex();
  renderAllFolders();
  _homeRenderHero();
}

// Archivage automatique PERMANENT (demandé 2026-11-30) : tout dossier conteneur (pas un bingo) dont aucun
// sous-dossier/bingo n'est non archivé — vide compris — est archivé, en remontant l'arbre (un parent
// dont c'est le dernier élément non archivé s'archive aussi). Appelé avant chaque écriture de l'index
// (_bingoSaveIndex) et à la réception de l'index (réécrit si réparé). N'écrit rien. Renvoie true si changé.
function _bingoAutoArchiveFolders() {
  let changed = false;
  const visit = f => {
    (f.folders || []).forEach(visit);
    if (_isFolderBingo(f) || f.archived) return;
    if ((f.folders || []).every(c => c.archived)) { f.archived = true; changed = true; }
  };
  (state.folders || []).forEach(visit);
  return changed;
}

// Désarchive un dossier et tous ses dossiers parents archivés (pas son contenu) — appelé aussi quand
// on crée/duplique/déplace quelque chose dans un dossier archivé, ou qu'on y ajoute une grille.
// N'écrit rien : l'appelant sauvegarde l'index ensuite. Renvoie true si un dossier a changé.
function _unarchiveFolderChain(id) {
  let changed = false;
  (id ? getFolderPath(state.folders, id) : []).forEach(f => { if (f.archived) { f.archived = false; changed = true; } });
  return changed;
}

// Dossier "épisode précédent" du dossier actif : parmi ses frères (même parent) de type 'episode',
// celui dont le numbering.number est le plus grand tout en restant strictement inférieur au sien.
// Retourne null si le dossier actif n'est pas lui-même un épisode numéroté, ou si aucun épisode
// précédent n'existe parmi ses frères.
function _previousEpisodeFolder(folder) {
  if (!folder || !folder.numbering || folder.numbering.type !== 'episode') return null;
  const parent = findParentFolder(state.folders, folder.id);
  const siblings = parent ? (parent.folders || []) : (state.folders || []);
  let best = null;
  siblings.forEach(f => {
    if (f.id === folder.id || !f.numbering || f.numbering.type !== 'episode') return;
    if (f.numbering.number >= folder.numbering.number) return;
    if (!best || f.numbering.number > best.numbering.number) best = f;
  });
  return best;
}

// Ensemble des textes de case (normalisés : trim + minuscule) actifs (non archivés) de l'épisode
// précédent du dossier donné — utilisé pour repérer les cases "nouvelles" (badge NEW).
// Retourne null si le dossier n'a pas d'épisode précédent (fonctionnalité inapplicable).
function _previousEpisodeActiveTextSet(folder) {
  const prev = _previousEpisodeFolder(folder);
  if (!prev) return null;
  const prevArchivedIds = prev.archivedElementIds || [];
  const set = new Set();
  (prev.elements || []).forEach(el => {
    if (prevArchivedIds.includes(el.id)) return;
    set.add((el.text || '').trim().toLowerCase());
  });
  return set;
}

// Numéro suivant pour un dossier numéroté du même type (saison/épisode) parmi ses frères (même parent)
function _nextFolderNumber(siblings, type) {
  const nums = siblings.filter(f => f.numbering && f.numbering.type === type).map(f => f.numbering.number);
  return nums.length ? Math.max(...nums) + 1 : 1;
}

// explicitNumbering : objet {type, number, subtitle} déjà choisi par l'utilisateur dans la modal
// (prioritaire) — si absent, on retombe sur l'auto-incrément à partir de la numérotation source.
// async : le dossier source doit être chargé en lourd (elements/grids complets) avant duplication,
// sinon la copie hériterait de tableaux vides pour tout dossier-bingo jamais ouvert cette session.
async function duplicateFolder(id, name, explicitNumbering) {
  await _bingoEnsureFoldersLoaded(_collectBingoFolderIds(findFolderById(state.folders, id)));
  const src = findFolderById(state.folders, id); // re-résoudre après l'await
  if (!src) return;
  const copy = JSON.parse(JSON.stringify(src));
  function remapIds(f) {
    f.id = uid();
    f.archived = false;
    const now = Date.now();
    f.createdAt = now;
    f.updatedAt = now;
    (f.grids || []).forEach(g => {
      g.id = uid();
      g.grid = Array.from({ length: MAX_SIZE * MAX_SIZE }, () => ({ elementId: null, checked: false, color: null }));
    });
    f.persistentCheckedIds = [];
    (f.elements || []).forEach(el => { el.checked = false; });
    (f.folders || []).forEach(remapIds);
    f.children = [...(f.grids || []).map(g => ({ type: 'grid', id: g.id })), ...(f.folders || []).map(sf => ({ type: 'folder', id: sf.id }))];
  }
  remapIds(copy);
  // Grilles (non archivées) de la copie générées d'office quand le bingo a assez de cases actives pour
  // leur taille (demandé 2026-11-30) — même tirage que Générer (generateOneGrid), cases décochées ;
  // sinon elles restent vides, à générer à la main comme avant.
  (function fillGrids(f) {
    const archivedIds = f.archivedElementIds || [];
    const active = (f.elements || []).filter(e => !archivedIds.includes(e.id));
    (f.grids || []).forEach(g => {
      const cellCount = (g.gridSize || 4) * (g.gridSize || 4);
      if (g.archived || active.length < cellCount) return;
      const pool = shuffle(active).slice(0, cellCount);
      for (let i = 0; i < cellCount; i++) g.grid[i] = { elementId: pool[i].id, checked: false, color: null };
    });
    (f.folders || []).forEach(fillGrids);
  })(copy);
  if (explicitNumbering) {
    copy.numbering = explicitNumbering;
    copy.name = formatNumberedFolderName(copy.numbering);
  } else if (src.numbering) {
    const parentForNumbering = findParentFolder(state.folders, id);
    const siblingsForNumbering = parentForNumbering ? (parentForNumbering.folders || []) : (state.folders || []);
    const subtitle = name || src.numbering.subtitle || '';
    copy.numbering = { type: src.numbering.type, number: _nextFolderNumber(siblingsForNumbering, src.numbering.type), subtitle, label: src.numbering.label };
    copy.name = formatNumberedFolderName(copy.numbering);
  } else {
    copy.numbering = null;
    copy.name = name || src.name + ' (copie)';
  }
  const parent = findParentFolder(state.folders, id);
  if (parent) {
    parent.folders.push(copy);
    parent.children.push({ type: 'folder', id: copy.id });
    _unarchiveFolderChain(parent.id); // dupliquer dans un dossier archivé le désarchive
  } else {
    state.folders.push(copy);
  }
  _localActiveFolderId = copy.folders[0]?.id || copy.id;
  _saveLocalActiveFolderId(_localActiveFolderId);
  // Toutes les grilles de la copie affichées d'emblée (comme switchFolder sans sélection mémorisée) :
  // sinon le 1er renderGrid() ne voit aucune grille et l'ouverture auto de Création ne se fait pas.
  const activeCopy = findFolderById([copy], _localActiveFolderId);
  _selectedGridIds = (activeCopy?.grids || []).filter(g => !g.archived).map(g => g.id).slice(0, MAX_VISIBLE_GRIDS);
  saveLocalSelectedGrids(_selectedGridIds);
  // Chaque nouveau dossier-bingo de la copie a son propre noeud bingo/data/<id> à créer, en plus de
  // l'index (structure + métadonnées légères) — cf plan §3, pattern 3c.
  _collectBingoFolderIds(copy).forEach(_bingoSaveFolder);
  _bingoSaveIndex();
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
}

function moveFolder(id, targetParentId) {
  // Retrait de la position actuelle
  const folder = findFolderById(state.folders, id);
  if (!folder) return;
  // Empêcher de se déplacer dans soi-même ou un descendant
  if (targetParentId && findFolderById([folder], targetParentId)) return;
  // Un dossier-bingo ne peut jamais recevoir de sous-dossier/bingo (feuille de l'arbre) — défense
  // en profondeur, en plus du filtrage déjà fait dans le select cible (_buildFolderSelectOptions).
  if (targetParentId) {
    const targetFolder = findFolderById(state.folders, targetParentId);
    if (targetFolder && _isFolderBingo(targetFolder)) return;
  }
  const oldParent = findParentFolder(state.folders, id);
  if (oldParent) {
    oldParent.folders = (oldParent.folders || []).filter(f => f.id !== id);
    oldParent.children = (oldParent.children || []).filter(c => c.id !== id);
  } else {
    state.folders = (state.folders || []).filter(f => f.id !== id);
  }
  // Insertion dans la nouvelle destination
  if (targetParentId) {
    const newParent = findFolderById(state.folders, targetParentId);
    if (!newParent) return;
    if (!newParent.folders) newParent.folders = [];
    if (!newParent.children) newParent.children = [];
    newParent.folders.push(folder);
    newParent.children.push({ type: 'folder', id: folder.id });
    _unarchiveFolderChain(targetParentId); // déplacer dans un dossier archivé le désarchive
  } else {
    if (!state.folders) state.folders = [];
    state.folders.push(folder);
  }
  // Seule la structure (parent/position) change — le contenu lourd du dossier déplacé ne bouge pas,
  // même si c'est un dossier-bingo (son id ne change pas) : index seul (plan §3, pattern 3a).
  _bingoSaveIndex();
  renderAllFolders();
  renderElements();
  renderGridsList();
  renderGrid();
}

// Importe une liste de textes (preset) dans un dossier, avec option de remplacement.
// Le tag d'origine affiché dans le panneau Cases (voir buildElementItem/getElementTags) est
// recalculé dynamiquement par comparaison de texte — rien à stocker ici.
function importElementTexts(texts, targetId, replace = false) {
  const dst = findFolderById(state.folders, targetId);
  if (!dst || !texts || texts.length === 0) return 0;
  if (replace) {
    dst.elements = [];
    dst.archivedElementIds = [];
    (dst.grids || []).forEach(g => {
      g.grid = g.grid.map(cell => ({ elementId: null, checked: false, color: null }));
    });
  }
  if (!dst.elements) dst.elements = [];
  const existingTexts = new Set(dst.elements.map(e => e.text.trim().toLowerCase()));
  let added = 0;
  texts.forEach(text => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (!existingTexts.has(trimmed.toLowerCase())) {
      dst.elements.push({ id: uid(), text: trimmed });
      existingTexts.add(trimmed.toLowerCase());
      added++;
    }
  });
  _bingoSaveFolder(targetId);
  renderElements();
  // Ajouter des cases ne touche aucune grille ; "remplacer" vide toutes celles du dossier cible.
  const rebuildIds = (replace && targetId === _localActiveFolderId) ? getVisibleGrids().map(gx => gx.id) : [];
  if (!_bingoRebuildGridCells(rebuildIds)) renderGrid();
  return added;
}

// ──────────────────────────────────────────────
// Presets de cases (globaux, réutilisables entre dossiers)
// ──────────────────────────────────────────────
function getElementPresets() {
  if (!Array.isArray(state.elementPresets)) state.elementPresets = [];
  return state.elementPresets;
}

// Dossiers de presets (1 seul niveau) : { id, name, createdAt, updatedAt }. Un preset rangé porte
// `folderId`. Chaque preset a aussi `updatedAt` et `elementDates` (date de modification de chaque case,
// tableau parallèle à `elements` — les cases restent de simples textes, cf getElementTags).
function getElementPresetFolders() {
  if (!Array.isArray(state.elementPresetFolders)) state.elementPresetFolders = [];
  return state.elementPresetFolders;
}

// Nom affiché d'un preset rangé dans un dossier : "<dossier> <preset>" (ex. "KL Classique"). Calculé à
// chaque affichage, jamais stocké — renommer le dossier renomme donc tous ses presets partout (liste,
// tags du panneau Cases, menu "Ajouter au preset"). Un dossier de presets (pas de folderId) garde son nom.
function _elementPresetDisplayName(item) {
  const folder = item.folderId && getElementPresetFolders().find(f => f.id === item.folderId);
  return folder ? `${folder.name} ${item.name}` : item.name;
}

// Met à jour la date de modification du preset et de son dossier (comme touchFolderChain côté Dossiers).
function _touchElementPreset(preset) {
  const now = Date.now();
  preset.updatedAt = now;
  const folder = preset.folderId && getElementPresetFolders().find(f => f.id === preset.folderId);
  if (folder) folder.updatedAt = now;
}

// Nettoie textes + dates ensemble (une case vide retirée emporte sa date, l'alignement est conservé).
function _cleanElementPresetEntries(texts, dates) {
  const elements = [];
  const elementDates = [];
  texts.forEach((t, i) => {
    const text = (t || '').trim();
    if (!text) return;
    elements.push(text);
    elementDates.push((dates && dates[i]) || 0);
  });
  return { elements, elementDates };
}

function updateElementPreset(id, name, texts, dates) {
  const preset = getElementPresets().find(p => p.id === id);
  if (!preset) return;
  preset.name = name.trim();
  Object.assign(preset, _cleanElementPresetEntries(texts, dates));
  _touchElementPreset(preset);
  _bingoSaveIndex();
}

function deleteElementPreset(id) {
  state.elementPresets = getElementPresets().filter(p => p.id !== id);
  _bingoSaveIndex();
}

// Tags dynamiques d'une case : noms des presets dont un texte correspond (comparaison insensible
// à la casse/espaces), recalculés à chaque affichage — jamais stockés sur la case elle-même.
function getElementTags(text) {
  const norm = (text || '').trim().toLowerCase();
  if (!norm) return [];
  return getElementPresets()
    .filter(p => (p.elements || []).some(t => (t || '').trim().toLowerCase() === norm))
    .map(_elementPresetDisplayName)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

// ──────────────────────────────────────────────
// Utilitaires
// ──────────────────────────────────────────────
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Sérialise l'état pour Firebase (supprime les undefined, convertit les tableaux).
// Équivalent à JSON.parse(JSON.stringify(obj)) mais sans passer par une chaîne de texte
// intermédiaire (state peut peser plusieurs centaines de Ko) — un clone récursif direct
// est nettement plus rapide, notable sur machine lente puisque _bingoSaveFolder()/
// _bingoSaveIndex() l'appellent à chaque action (cocher une case, etc). Mêmes règles que
// JSON : clé → undefined omise dans un objet, undefined → null dans un tableau ; pas de
// Date/Map/Set dans state.
function sanitizeForFirebase(obj) {
  if (Array.isArray(obj)) {
    return obj.map(v => (v === undefined ? null : sanitizeForFirebase(v)));
  }
  if (obj !== null && typeof obj === 'object') {
    const out = {};
    for (const key in obj) {
      const v = obj[key];
      if (v !== undefined) out[key] = sanitizeForFirebase(v);
    }
    return out;
  }
  return obj;
}

// ──────────────────────────────────────────────
// Firebase — scission index (léger, toujours chargé) / data (lourd, par dossier-bingo) / trash
// ──────────────────────────────────────────────
// Contexte : state.folders est un arbre récursif (pas un "groupe" plat comme Tier List). Un dossier
// est un "dossier-bingo" (a une entrée bingo/data/<id>) ssi _isFolderBingo(folder) est vrai — lit
// folder.type ('bingo'/'folder'), fixé explicitement dès la création (cf createFolder). Un dossier
// conteneur (ex. "Saison 1" qui n'a que des sous-dossiers) n'a pas d'entrée data,
// tout son contenu (même un éventuel elements[] hérité d'un vieux thème, cf migrateState v3→v4) reste
// dans l'index. L'index garde par dossier un tableau folder.grids ALLÉGÉ (id/archived/hidden/title/
// locked/name, sans le tableau grid[] de 25 cellules) plutôt qu'un "gridsMeta" séparé : toutes les
// lectures cross-arbre existantes (_isFolderBingo, _collectEpisodeFolders, _flattenFoldersForRecent,
// _renderRecentFolderPaths) ne lisent jamais folder.grids[].grid, seulement
// archived/hidden/name/length — donc réutilisables telles quelles sans aucune modification.
const _dbBingoIndex = window._db.ref('bingo/index');
const _dbBingoData  = window._db.ref('bingo/data');
const _dbBingoTrash = window._db.ref('bingo/trash');
// Suggestions de cases : bingo/suggestions/<id du dossier périmètre>/<id suggestion> = { text, createdAt }.
// Objet indexé par id (pas un tableau) : chaque ajout/renommage/suppression n'écrit que sa propre
// entrée, donc plusieurs utilisateurs peuvent modifier la liste en même temps sans s'écraser.
const _dbBingoSuggestions = window._db.ref('bingo/suggestions');
let _bingoSuggestions = [];            // [{ id, text, createdAt }] du périmètre actif
let _bingoSuggestionsScopeId = null;   // id du dossier périmètre actuellement écouté
let _bingoSuggestionsHandler = null;

// Parcourt récursivement un noeud dossier (et ses sous-dossiers) et retourne les ids de tous les
// dossiers-bingo rencontrés (grilles.length > 0) — utilisé par duplicateFolder/deleteFolder/
// trashRestore pour savoir quelles entrées bingo/data/<id> écrire ou charger.
function _collectBingoFolderIds(folderNode) {
  const ids = [];
  if (!folderNode) return ids;
  if (_isFolderBingo(folderNode)) ids.push(folderNode.id);
  (folderNode.folders || []).forEach(f => ids.push(..._collectBingoFolderIds(f)));
  return ids;
}

// Variante sur toute la forêt de dossiers (racine state.folders) — utilisée par le point d'entrée
// "importer les cases d'un autre dossier" qui doit pouvoir lire elements[] de n'importe quel dossier.
function _collectAllBingoFolderIds(foldersArray) {
  const ids = [];
  (foldersArray || []).forEach(f => ids.push(..._collectBingoFolderIds(f)));
  return ids;
}

// Version allégée d'un dossier pour l'index : conserve la structure (folders/children récursifs)
// mais retire les champs lourds (elements/archivedElementIds/persistentCheckedIds) sauf pour un
// dossier non-bingo qui les garde (vieux thème racine avec elements mais grids:[], cf plan §1) —
// et allège chaque grille (retire g.grid, le tableau de cellules).
function _bingoIndexFolder(f) {
  const bingo = _isFolderBingo(f);
  const out = {
    id: f.id, name: f.name, type: f.type || (bingo ? 'bingo' : 'folder'),
    archived: !!f.archived, locked: !!f.locked,
    numbering: f.numbering || null, createdAt: f.createdAt, updatedAt: f.updatedAt,
    children: f.children || [],
    grids: (f.grids || []).map(g => ({ id: g.id, name: g.name, archived: !!g.archived, hidden: !!g.hidden, title: g.title || '', locked: !!g.locked })),
    folders: (f.folders || []).map(_bingoIndexFolder),
  };
  if (!bingo) {
    // Dossier conteneur (jamais d'entrée data) : ses champs "lourds" restent la seule copie qui existe.
    out.elements = f.elements || [];
    out.archivedElementIds = f.archivedElementIds || [];
    out.persistentCheckedIds = f.persistentCheckedIds || [];
  }
  return out;
}

function _bingoBuildIndexPayload() {
  return {
    folders: (state.folders || []).map(_bingoIndexFolder),
    currentEventFolderId: state.currentEventFolderId || null,
    currentEventTierlistId: state.currentEventTierlistId || null,
    elementPresets: state.elementPresets || [],
    elementPresetFolders: state.elementPresetFolders || [],
  };
}

// Contenu lourd d'UN dossier-bingo précis (autonome : grids[] complet avec cellules, redondant avec
// l'index sur id/archived/hidden/title/locked — voulu, cf plan §1). activeGridId n'a jamais été un
// champ d'UI affiché (la vraie sélection visible est _selectedGridIds, local uniquement) mais était
// inclus dans l'ancien saveState() complet — conservé ici pour ne rien perdre silencieusement.
function _bingoBuildFolderPayload(folderId) {
  const f = findFolderById(state.folders, folderId);
  if (!f) return null;
  return {
    elements: f.elements || [],
    archivedElementIds: f.archivedElementIds || [],
    persistentCheckedIds: f.persistentCheckedIds || [],
    grids: f.grids || [],
    activeGridId: f.activeGridId || null,
  };
}

function _bingoSaveIndex() {
  if (_bingoRemoteUpdate || !_firebaseReady) return;
  _bingoAutoArchiveFolders();
  _dbBingoIndex.set(sanitizeForFirebase(_bingoBuildIndexPayload())).catch(e => console.warn('Bingo index save error:', e));
}

// folderId -> Set des empreintes JSON encore "en vol" (envoyées par CE client, écho pas encore
// reçu) — permet à l'écho de confirmation du serveur (souscription active, cf
// _bingoSetActiveSeasonSubscription) de reconnaître "c'est une de mes propres écritures qui
// revient, rien de nouveau" et sauter le re-render complet dans ce cas.
// Un Set (pas juste la dernière valeur) est nécessaire car Firebase répond de façon asynchrone :
// si on coche 2 cases avant que l'écho de la 1ère écriture revienne, une simple variable
// "dernier envoi" serait déjà écrasée par la 2e écriture quand l'écho de la 1ère arrive, et la
// comparaison échouerait à tort — déclenchant un renderGrid() complet (badge recréé, animation
// qui rejoue) à chaque case cochée dès qu'on joue à un rythme normal, plus rapide que l'aller-
// retour réseau. Chaque empreinte est retirée du Set dès que son écho correspondant est reçu
// (cf le handler dans _bingoSetActiveSeasonSubscription).
const _bingoInFlightPayloadJSON = new Map();

function _bingoSaveFolder(folderId) {
  if (_bingoRemoteUpdate || !_firebaseReady || !folderId) return;
  const payload = _bingoBuildFolderPayload(folderId);
  if (!payload) return;
  // Marquer le dossier "chargé" AVANT le .set() : sur le shim de test (et potentiellement en conditions
  // réelles avec écho local Firebase), .set() peut redéclencher SYNCHRONEMENT le listener d'index (le
  // .set() sur bingo/data ne le déclenche pas lui-même, mais un _bingoSaveIndex() qui suit immédiatement
  // dans le même appelant, si — cf plan §3, presque tous les patterns 1 enchaînent _bingoSaveFolder PUIS
  // _bingoSaveIndex). Sans ce marquage, _mergeLight verrait ce dossier comme "jamais chargé" et
  // écraserait son contenu lourd tout juste écrit avec les grilles allégées de l'index (perte du
  // tableau grid[] de cellules en pleine écriture).
  _bingoLoadedFolders.add(folderId);
  const sanitized = sanitizeForFirebase(payload);
  // Empreinte AVANT sanitizeForFirebase (le JSON envoyé et celui reçu en écho passent tous deux
  // par le même aller-retour JSON, donc identiques bit à bit s'il s'agit bien du même contenu).
  if (!_bingoInFlightPayloadJSON.has(folderId)) _bingoInFlightPayloadJSON.set(folderId, new Set());
  const inFlight = _bingoInFlightPayloadJSON.get(folderId);
  // Garde-fou anti-fuite mémoire : un écho qui ne reviendrait jamais (perte réseau, erreur .set()
  // silencieuse) laisserait sinon une empreinte orpheline indéfiniment. 20 est très large par
  // rapport au rythme réel de clics × latence réseau (quelques écritures en vol tout au plus).
  if (inFlight.size >= 20) inFlight.delete(inFlight.values().next().value);
  const sanitizedJSON = JSON.stringify(sanitized);
  inFlight.add(sanitizedJSON);
  // Ce qu'on envoie devient, par définition, notre nouvel état local connu — évite de le
  // recalculer plus tard pour la comparaison de secours de _bingoSetActiveSeasonSubscription.
  _bingoLastKnownPayloadJSON.set(folderId, sanitizedJSON);
  _dbBingoData.child(folderId).set(sanitized).catch(e => console.warn('Bingo folder save error:', e));
}

// Faîtière (équivalent tlSave côté Tier List, cf ligne ~6182) : écrit toujours le dossier PUIS
// l'index, dans cet ordre (cf commentaire de _bingoSaveFolder ci-dessus) — remplace la paire
// _bingoSaveFolder(id); _bingoSaveIndex(); répétée telle quelle sur la plupart des actions qui
// touchent une grille/dossier (créer/renommer/dupliquer/verrouiller/désarchiver une grille…).
// NE PAS utiliser pour cocher/décocher une case : cette action, la plus fréquente de l'app, ne
// doit écrire QUE le dossier (appeler _bingoSaveFolder seul) — jamais l'index à chaque case.
function _bingoSave(folderId) {
  _bingoSaveFolder(folderId);
  _bingoSaveIndex();
}

function _bingoSaveTrash() {
  if (_bingoRemoteUpdate || !_firebaseReady) return;
  _dbBingoTrash.set(sanitizeForFirebase(state.trash || [])).catch(e => console.warn('Bingo trash save error:', e));
}

// Fusionne le contenu lourd reçu de bingo/data/<folderId> dans le dossier correspondant en mémoire.
// Écrase grids[].archived avec la valeur de l'index (source de vérité pour ce flag, cf archiveFolder
// qui ne réécrit que l'index) — sinon rouvrir un dossier archivé-puis-désarchivé pourrait réafficher
// un état obsolète si son noeud data n'a pas été resauvegardé depuis l'archivage (plan §3, pattern 3b).
function _bingoMergeDataIntoState(folderId, rawData) {
  const f = findFolderById(state.folders, folderId);
  if (!f) return;
  const data = rawData || {};
  const indexArchivedById = new Map((f.grids || []).map(g => [g.id, g.archived]));
  f.elements = data.elements || [];
  f.archivedElementIds = data.archivedElementIds || [];
  f.persistentCheckedIds = data.persistentCheckedIds || [];
  f.activeGridId = data.activeGridId || null;
  f.grids = (data.grids || []).map(g => {
    if (indexArchivedById.has(g.id)) g.archived = indexArchivedById.get(g.id);
    if (g.hidden === undefined) g.hidden = false;
    if (g.title === undefined) g.title = '';
    if (g.locked === undefined) g.locked = false;
    return g;
  });
  // Complète chaque grille avec un tableau grid[] de taille MAX_SIZE² (restauration des cases lors
  // d'un ré-agrandissement) — même logique que l'ancien listener unique, appliquée ici pour que
  // TOUT chemin de chargement lourd (chargement à la demande, souscription active, migration) en
  // bénéficie uniformément, sans dépendre de l'appelant pour y penser.
  f.grids.forEach(g => {
    if (!g.grid || g.grid.length === 0) {
      g.grid = Array.from({ length: MAX_SIZE * MAX_SIZE }, () => ({ elementId: null, checked: false, color: null }));
    } else {
      while (g.grid.length < MAX_SIZE * MAX_SIZE) g.grid.push({ elementId: null, checked: false, color: null });
    }
  });
}

// ── Chargement à la demande (par dossier-bingo précis, lecture seule — jamais d'écriture) ──
const _bingoLoadedFolders = new Set();        // folderId -> chargé (jamais déchargé pendant la session)
const _bingoLoadPromises  = new Map();        // folderId -> Promise en cours (dédup des appels concurrents)

// folderId -> dernière empreinte JSON (sanitizeForFirebase + stringify) connue comme correspondant
// exactement à l'état local du dossier — mise à jour à chaque écriture (_bingoSaveFolder) et à
// chaque fusion réussie d'un snapshot distant (_bingoMergeDataIntoState). Évite de reconstruire
// le payload + sanitize + stringify à chaque snapshot juste pour la comparaison de secours dans
// _bingoSetActiveSeasonSubscription (cf commentaire sur place) — coûteux au chargement d'une
// saison à plusieurs épisodes ou pendant une rafale de clics.
const _bingoLastKnownPayloadJSON = new Map();

async function _bingoEnsureFolderLoaded(folderId) {
  if (!folderId) return null;
  if (_bingoLoadedFolders.has(folderId)) return findFolderById(state.folders, folderId);
  if (_bingoLoadPromises.has(folderId)) return _bingoLoadPromises.get(folderId);
  const promise = _dbBingoData.child(folderId).once('value').then(snapshot => {
    const rawVal = snapshot.val();
    _bingoMergeDataIntoState(folderId, rawVal);
    _bingoLoadedFolders.add(folderId);
    _bingoLastKnownPayloadJSON.set(folderId, JSON.stringify(rawVal));
    _bingoLoadPromises.delete(folderId);
    return findFolderById(state.folders, folderId);
  }).catch(e => { console.warn('Bingo folder load error:', e); _bingoLoadPromises.delete(folderId); throw e; });
  _bingoLoadPromises.set(folderId, promise);
  return promise;
}

function _bingoEnsureFoldersLoaded(folderIds) {
  return Promise.all([...new Set((folderIds || []).filter(Boolean))].map(_bingoEnsureFolderLoaded));
}

// Périmètre de chargement pour NEW/Stats à partir d'un dossier-bingo donné : sa "saison" (dossier
// parent le plus proche, ou lui-même s'il est déjà à la racine) et tous les épisodes de cette saison.
// Réutilise _findStatsScopeFolder/_collectEpisodeFolders telles quelles (déjà lisibles depuis l'index
// seul, aucune des deux ne touche folder.grids[].grid) — ne fait AUCUNE écriture, uniquement des
// .once('value') en lecture + fusion mémoire, jamais _bingoSaveFolder/_bingoSaveIndex (cf plan §2,
// point central validé : lecture et écriture restent strictement découplées).
async function _bingoEnsureSeasonLoaded(folderId) {
  const folder = findFolderById(state.folders, folderId);
  if (!folder) return;
  const scope = _findStatsScopeFolder(folder);
  if (!scope) return;
  const episodeFolders = _collectEpisodeFolders(scope);
  const ids = new Set(episodeFolders.map(f => f.id));
  if (_isFolderBingo(folder)) ids.add(folder.id); // le dossier lui-même, même si scope = son parent
  if (_isFolderBingo(scope)) ids.add(scope.id);   // scope peut être bingo (bingo racine, pas de parent)
  await _bingoEnsureFoldersLoaded([...ids]);
}

// ──────────────────────────────────────────────
// Corbeille (chargée à la demande, jamais de listener permanent — cf _dbBingoTrash.once ci-dessous)
// ──────────────────────────────────────────────
// _bingoSaveTrash() fait un .set() qui REMPLACE tout le noeud bingo/trash : sans garantie que
// state.trash reflète l'état distant le plus récent, une suppression effectuée sans avoir jamais
// chargé la corbeille dans cette session écraserait silencieusement le contenu déjà présent sur
// Firebase. _bingoEnsureTrashLoaded() est donc appelée avant TOUTE écriture (push/restore/empty),
// pas seulement à l'ouverture de la modale — .once() no-op si déjà chargée cette session.
let _bingoTrashLoaded = false;
let _bingoTrashLoadPromise = null;
function _bingoEnsureTrashLoaded() {
  if (_bingoTrashLoaded) return Promise.resolve();
  if (_bingoTrashLoadPromise) return _bingoTrashLoadPromise;
  _bingoTrashLoadPromise = _dbBingoTrash.once('value').then(snapshot => {
    const val = snapshot.val();
    state.trash = Array.isArray(val) ? val : (val ? Object.values(val) : []);
    _bingoTrashLoaded = true;
    _bingoTrashLoadPromise = null;
  }).catch(e => { console.warn('Bingo trash load error:', e); _bingoTrashLoadPromise = null; });
  return _bingoTrashLoadPromise;
}

async function trashPush(entry) {
  await _bingoEnsureTrashLoaded();
  if (!state.trash) state.trash = [];
  // id stable : trashRestore le réutilise pour retrouver l'entrée après un await sans dépendre de
  // sa position dans le tableau (le listener bingo/trash peut remplacer state.trash en entier entre-
  // temps si un autre client modifie la corbeille pendant l'attente).
  state.trash.push({ id: uid(), ...entry, deletedAt: Date.now() });
}

// async : le snapshot restauré (entry.data) contient déjà tout le contenu lourd (capturé au moment
// de la suppression), donc pas d'attente pour LUI — mais restaurer une grille seule (entry.type ===
// 'grid') l'insère dans folder.grids, qui doit être le VRAI tableau du dossier cible (chargé), sinon
// la grille restaurée serait perdue à la prochaine fusion d'un snapshot data sur ce dossier.
async function trashRestore(idx) {
  await _bingoEnsureTrashLoaded();
  if (!state.trash) return;
  const entry = state.trash[idx];
  if (!entry) return;
  const entryId = entry.id; // capturé avant l'await — sert à retrouver l'entrée sans dépendre de idx

  if (entry.type === 'grid') {
    await _bingoEnsureFolderLoaded(entry.folderId || entry.themeId);
  }

  // Re-résoudre l'entrée par id (pas par idx) après l'éventuel await : le listener bingo/trash peut
  // avoir remplacé state.trash en entier pendant l'attente (autre client qui vide/modifie la
  // corbeille) — réindexer par position risquerait de restaurer/supprimer la mauvaise entrée.
  const entryNowIdx = state.trash.findIndex(e => e.id === entryId);
  if (entryNowIdx === -1) return;
  const entryNow = state.trash[entryNowIdx];
  state.trash.splice(entryNowIdx, 1);

  const restoredBingoFolderIds = [];
  if (entryNow.type === 'folder' || entryNow.type === 'theme') {
    if (!state.folders) state.folders = [];
    state.folders.push(entryNow.data);
    restoredBingoFolderIds.push(..._collectBingoFolderIds(entryNow.data));
  } else if (entryNow.type === 'subtheme') {
    const parent = findFolderById(state.folders, entryNow.themeId);
    if (parent) {
      if (!parent.folders) parent.folders = [];
      parent.folders.push(entryNow.data);
      restoredBingoFolderIds.push(..._collectBingoFolderIds(entryNow.data));
    }
  } else if (entryNow.type === 'grid') {
    const folder = findFolderById(state.folders, entryNow.folderId || entryNow.themeId);
    if (folder) {
      if (!folder.grids) folder.grids = [];
      folder.grids.push(entryNow.data);
      if (_isFolderBingo(folder)) restoredBingoFolderIds.push(folder.id);
    }
  }

  // DATA avant INDEX (même règle que Tier List, cf plan §3 pattern 3e) : si la 2e écriture échouait,
  // le contenu restauré resterait au moins présent dans son propre noeud data.
  restoredBingoFolderIds.forEach(_bingoSaveFolder);
  _bingoSaveTrash();
  _bingoSaveIndex();
  renderAllFolders();
  renderGridsList();
  renderGrid();
  renderElements();
  // Rendu de la liste de corbeille intégré ici (plutôt que laissé à la charge de chaque appelant) :
  // devenue async (chargement d'un dossier cible pour restaurer une grille), un appelant qui enchaînait
  // trashRestore(idx); renderTrashList(); de façon synchrone afficherait sinon un état pas encore à jour.
  if (typeof renderTrashList === 'function') renderTrashList();
}

function trashEmpty() {
  state.trash = [];
  _bingoSaveTrash();
}

// ──────────────────────────────────────────────
// Éléments DOM
// ──────────────────────────────────────────────
const inputEl          = document.getElementById('new-element-input');
const btnAdd           = document.getElementById('btn-add-element');
const listActive       = document.getElementById('elements-list');
const listArchived     = document.getElementById('elements-archived');
const listSuggestions  = document.getElementById('elements-suggestions');
const elementCount     = document.getElementById('element-count');
const tabBtns          = document.querySelectorAll('.tab-btn');
const sizeDisplay      = document.getElementById('grid-size-display');
const btnSizeMinus     = document.getElementById('btn-size-minus');
const btnSizePlus      = document.getElementById('btn-size-plus');
const btnGenerate      = document.getElementById('btn-generate');
const gridError        = document.getElementById('grid-error');
const btnNewGrid       = document.getElementById('btn-new-grid');
const gridWrapper        = document.getElementById('grid-wrapper');
// Bouton "New" (visible seulement quand le dossier actif est un épisode ayant un épisode
// précédent parmi ses frères) : bascule l'affichage du badge NEW sur les cases nouvelles.
const btnToggleNewBadge = document.getElementById('btn-toggle-new-badge');
function _updateNewBadgeButton() {
  if (!btnToggleNewBadge) return;
  const s = activeSubtheme();
  const applicable = !!(s && _previousEpisodeFolder(s));
  btnToggleNewBadge.classList.toggle('hidden', !applicable);
  btnToggleNewBadge.setAttribute('aria-pressed', _localShowNewBadge ? 'true' : 'false');
  btnToggleNewBadge.innerHTML = `<i data-lucide="${_localShowNewBadge ? 'eye' : 'eye-off'}"></i> New`;
  if (window.lucide) lucide.createIcons({ root: btnToggleNewBadge });
}
btnToggleNewBadge?.addEventListener('click', () => {
  saveLocalShowNewBadge(!_localShowNewBadge);
  _updateNewBadgeButton();
  renderGrid();
});
const bingoLayout              = document.getElementById('bingo-layout');

// ──────────────────────────────────────────────
// Rendu : liste d'éléments
// ──────────────────────────────────────────────
// Reconstruire la liste des cases est coûteux (tri + scan de toutes les grilles
// par case) : inutile de le faire pendant que le panneau est fermé et invisible.
// On le rattrape via openCasesPanel() qui force un render à l'ouverture.
let _casesPanelDirty = false;

// ── Sélection (cases à cocher) du panneau Cases ──
// Ids cochés dans l'onglet affiché (cases Actives/Archivées, ou idées dans l'onglet Idées). État local
// uniquement (jamais écrit dans Firebase), vidé à chaque changement d'onglet ; les ids qui n'existent
// plus dans l'onglet (case supprimée/déplacée, autre bingo, idée retirée par un autre) sont retirés à
// chaque renderElements(). Une case cochée puis masquée par le filtre Tag/recherche reste cochée.
const _casesSel = new Set();
function _casesCurrentTab() {
  return document.querySelector('.elements-tabs .tab-btn.active')?.dataset.tab || 'active';
}
function _casesCurrentList() {
  const tab = _casesCurrentTab();
  return tab === 'archived' ? listArchived : tab === 'suggestions' ? listSuggestions : listActive;
}
// Tous les ids de l'onglet, sans tenir compte du filtre Tag/recherche.
function _casesTabIds(tab) {
  if (tab === 'suggestions') return new Set(_bingoSuggestions.map(sg => sg.id));
  const s = activeSubtheme();
  if (!s) return new Set();
  const arch = new Set(s.archivedElementIds || []);
  return new Set((s.elements || []).filter(e => (tab === 'archived') === arch.has(e.id)).map(e => e.id));
}
function _hideCasesBulkConfirm() {
  document.getElementById('cases-bulk-confirm')?.classList.add('hidden');
}
function _clearCasesSel() {
  _casesSel.clear();
  document.querySelectorAll('#cases-panel .cases-sel-check').forEach(cb => { cb.checked = false; });
  _hideCasesBulkConfirm();
  _updateCasesBulkUI();
}
// Boutons Activer/Archiver/Supprimer : non cliquables sans sélection, ou quand les cases sont déjà
// dans l'onglet visé (Activer dans Actives, Archiver dans Archivées). "Tout" : coché si toutes les
// cases visibles le sont, à moitié si une partie seulement.
function _updateCasesBulkUI() {
  const tab = _casesCurrentTab();
  const n = _casesSel.size;
  const btnAct = document.getElementById('btn-cases-activate');
  const btnArc = document.getElementById('btn-cases-archive');
  const btnDel = document.getElementById('btn-cases-delete');
  if (btnAct) btnAct.disabled = !n || tab === 'active';
  if (btnArc) btnArc.disabled = !n || tab === 'archived';
  if (btnDel) btnDel.disabled = !n;
  const selAll = document.getElementById('cases-select-all');
  if (!selAll) return;
  const visIds = [..._casesCurrentList().querySelectorAll(':scope > .element-item[data-id]')].map(li => li.dataset.id);
  const nVisSel = visIds.filter(id => _casesSel.has(id)).length;
  selAll.disabled = !visIds.length;
  selAll.checked = visIds.length > 0 && nVisSel === visIds.length;
  selAll.indeterminate = nVisSel > 0 && nVisSel < visIds.length;
}
// Case à cocher en tête d'une ligne du panneau Cases (case ou idée). Le clic ne déclenche pas le
// renommage (clic gauche sur la ligne).
function _addCasesSelCheck(li, id) {
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'cases-sel-check';
  cb.checked = _casesSel.has(id);
  cb.addEventListener('click', e => e.stopPropagation());
  cb.addEventListener('change', () => {
    if (cb.checked) _casesSel.add(id); else _casesSel.delete(id);
    _hideCasesBulkConfirm();
    _updateCasesBulkUI();
  });
  li.classList.add('has-case-check');
  li.insertBefore(cb, li.firstChild);
}
// Vide les cellules des grilles du dossier qui contiennent une des cases.
// Ids des grilles AFFICHÉES dont une case visible porte l'un de ces éléments — seules grilles à
// reconstruire (cf _bingoRebuildGridCells) quand ces éléments sont renommés, archivés ou supprimés.
// À appeler AVANT _emptyCellsOfElements (qui retire justement ces éléments des cases).
function _bingoGridIdsShowingElements(idSet) {
  if (!idSet || !idSet.size) return [];
  return getVisibleGrids()
    .filter(gx => gx.grid.slice(0, gx.gridSize * gx.gridSize).some(c => c && idSet.has(c.elementId)))
    .map(gx => gx.id);
}

function _emptyCellsOfElements(s, idSet) {
  if (!idSet.size) return;
  (s.grids || []).forEach(g => {
    g.grid = g.grid.map(cell =>
      idSet.has(cell.elementId) ? { elementId: null, checked: false, color: null } : cell
    );
  });
}
// Activer (toArchived=false) / Archiver (true) les cases cochées — ou, dans l'onglet Idées, placer les
// idées cochées dans les cases (pas de doublon de texte : une case
// existante est juste passée dans l'onglet visé ; les idées placées sont retirées pour tout le monde).
// Un seul enregistrement et un seul rendu pour toute la sélection.
function _casesBulkMove(toArchived) {
  const s = activeSubtheme();
  const tab = _casesCurrentTab();
  const ids = [..._casesSel];
  if (!s || !ids.length) return;
  if (!s.archivedElementIds) s.archivedElementIds = [];
  const toEmpty = new Set();
  const setArchived = (elId, archived) => {
    const isArch = s.archivedElementIds.includes(elId);
    if (archived && !isArch) { s.archivedElementIds.push(elId); toEmpty.add(elId); }
    else if (!archived && isArch) s.archivedElementIds = s.archivedElementIds.filter(x => x !== elId);
  };
  const placedSuggestionIds = [];
  if (tab === 'suggestions') {
    if (!s.elements) s.elements = [];
    ids.forEach(id => {
      const sg = _bingoSuggestions.find(x => x.id === id);
      if (!sg) return;
      const key = sg.text.trim().toLowerCase();
      const existing = s.elements.find(e => e.text.trim().toLowerCase() === key);
      if (existing) {
        setArchived(existing.id, toArchived);
      } else {
        const newId = uid();
        s.elements.push({ id: newId, text: sg.text });
        if (toArchived) s.archivedElementIds.push(newId);
      }
      placedSuggestionIds.push(id);
    });
  } else {
    const existingIds = new Set((s.elements || []).map(e => e.id));
    ids.filter(id => existingIds.has(id)).forEach(id => setArchived(id, toArchived));
  }
  const affectedGridIds = _bingoGridIdsShowingElements(toEmpty);
  _emptyCellsOfElements(s, toEmpty);
  _casesSel.clear();
  _hideCasesBulkConfirm();
  _bingoSaveFolder(s.id);
  if (placedSuggestionIds.length) _deleteSuggestions(placedSuggestionIds);
  renderElements();
  // Seules les grilles où une case archivée était posée changent (réactiver/ajouter ne touche aucune
  // case) ; le bouton Générer, qui dépend du nombre de cases actives, est mis à jour dans tous les cas.
  if (!_bingoRebuildGridCells(affectedGridIds)) renderGrid();
}
// Supprimer les cases cochées (vidées des grilles) ou, dans l'onglet Idées,
// les idées cochées (pour tout le monde). Appelé après la confirmation inline.
function _casesBulkDelete() {
  const tab = _casesCurrentTab();
  const ids = [..._casesSel];
  _casesSel.clear();
  _hideCasesBulkConfirm();
  if (!ids.length) { _updateCasesBulkUI(); return; }
  if (tab === 'suggestions') {
    _deleteSuggestions(ids);
    renderElements();
    return;
  }
  const s = activeSubtheme();
  if (!s) return;
  const idSet = new Set(ids);
  s.elements = (s.elements || []).filter(e => !idSet.has(e.id));
  s.archivedElementIds = (s.archivedElementIds || []).filter(id => !idSet.has(id));
  const affectedGridIds = _bingoGridIdsShowingElements(idSet);
  _emptyCellsOfElements(s, idSet);
  _bingoSaveFolder(s.id);
  renderElements();
  if (!_bingoRebuildGridCells(affectedGridIds)) renderGrid();
}

// Met dans la ligne invisible .cases-width-sizer le texte le plus large (mesuré au canvas, même police
// que les cases) : elle donne sa largeur au panneau Cases (cf CSS #cases-panel).
let _casesWidthCtx = null;
function _updateCasesWidthSizer(texts) {
  const el = document.getElementById('cases-width-sizer-text');
  if (!el) return;
  if (!_casesWidthCtx) _casesWidthCtx = document.createElement('canvas').getContext('2d');
  const cs = getComputedStyle(el);
  _casesWidthCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  let best = '', bestW = -1;
  texts.forEach(txt => {
    const w = _casesWidthCtx.measureText(txt).width;
    if (w > bestW) { bestW = w; best = txt; }
  });
  if (el.textContent !== best) el.textContent = best;
}

function renderElements() {
  const panelEl = document.getElementById('cases-panel');
  if (panelEl && !panelEl.classList.contains('open')) {
    _casesPanelDirty = true;
    return;
  }
  _casesPanelDirty = false;
  // La largeur du panneau suit la case la plus longue (cf CSS #cases-panel) : si elle change, les
  // grilles doivent être redimensionnées (voir fin de fonction).
  const prevPanelW = panelEl ? panelEl.offsetWidth : 0;
  const t = activeTheme();
  const s = activeSubtheme();
  const folderNameEl = document.getElementById('cases-panel-folder-name');
  if (folderNameEl) {
    folderNameEl.textContent = s ? `(${s.name})` : (t ? `(${t.name})` : '');
  }
  if (!t || !s) {
    listActive.innerHTML = '';
    listArchived.innerHTML = '';
    listSuggestions.innerHTML = '';
    elementCount.textContent = '0';
    _casesSel.clear();
    _hideCasesBulkConfirm();
    _updateCasesBulkUI();
    _updateCasesWidthSizer([]);
    return;
  }
  // Retirer de la sélection ce qui n'est plus dans l'onglet affiché.
  const tabIds = _casesTabIds(_casesCurrentTab());
  let selPruned = false;
  [..._casesSel].forEach(id => { if (!tabIds.has(id)) { _casesSel.delete(id); selPruned = true; } });
  if (selPruned) _hideCasesBulkConfirm();
  const archivedIds = s.archivedElementIds || [];
  const sElems = s.elements || [];

  // Filtre par tag (presets dont le texte de la case fait partie) : contrôle du panneau Cases.
  // Une case peut avoir plusieurs tags — recalculés dynamiquement à chaque rendu.
  // Filtre par texte (recherche) : la barre d'ajout de case sert aussi de recherche.
  const filterSelect = document.getElementById('elements-filter-tag-select');
  const tagsOf = e => getElementTags(e.text);
  if (filterSelect) {
    const tags = [...new Set(sElems.flatMap(tagsOf))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const prevValue = filterSelect.value;
    filterSelect.innerHTML = '<option value="">Tous</option>';
    tags.forEach(tag => {
      const opt = document.createElement('option');
      opt.value = tag;
      opt.textContent = tag;
      filterSelect.appendChild(opt);
    });
    filterSelect.value = tags.includes(prevValue) ? prevValue : '';
  }
  const filterTag = filterSelect ? filterSelect.value : '';
  const searchText = inputEl ? _searchNorm(inputEl.value.trim()) : '';
  const filteredElems = sElems
    .filter(e => !filterTag || tagsOf(e).includes(filterTag))
    .filter(e => !searchText || _searchNorm(e.text).includes(searchText));

  const elemCompare = (a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: 'base' });
  const active   = filteredElems.filter(e => !archivedIds.includes(e.id)).sort(elemCompare);
  const archived = filteredElems.filter(e => archivedIds.includes(e.id)).sort(elemCompare);

  elementCount.textContent = active.length;

  // Mettre à jour les compteurs sur les onglets Actives / Archivées
  const tabActive   = document.querySelector('.tab-btn[data-tab="active"]');
  const tabArchived = document.querySelector('.tab-btn[data-tab="archived"]');
  if (tabActive)   tabActive.textContent   = `Actives (${active.length})`;
  if (tabArchived) tabArchived.textContent = `Archivées (${archived.length})`;

  // Calculés une seule fois pour toute la liste (pas par élément) : sur un dossier avec beaucoup
  // de cases, refaire ces filter/getVisibleGrids() dans buildElementItem() à chaque élément de la
  // liste multipliait le travail par le nombre de cases à chaque case cochée (renderElements()
  // est rappelée à chaque clic quand le panneau est ouvert).
  const nonArchivedGrids = (s.grids || []).filter(gx => !gx.archived);
  const visGrids = getVisibleGrids ? getVisibleGrids() : [];

  listActive.innerHTML = '';
  active.forEach(el => {
    listActive.appendChild(buildElementItem(el, false, nonArchivedGrids, visGrids));
  });

  listArchived.innerHTML = '';
  archived.forEach(el => {
    listArchived.appendChild(buildElementItem(el, true, nonArchivedGrids, visGrids));
  });

  // Onglet Suggestions : liste partagée du dossier (filtrée par la recherche, pas par tag).
  const suggestions = _bingoSortedSuggestions(searchText);
  const tabSuggestions = document.querySelector('.tab-btn[data-tab="suggestions"]');
  if (tabSuggestions) tabSuggestions.textContent = `Idées (${suggestions.length})`;
  if (!_suggestionEditingIn(listSuggestions)) {
    listSuggestions.innerHTML = '';
    suggestions.forEach(sg => listSuggestions.appendChild(_buildSuggestionItem(sg, true)));
  }
  if (window.lucide) lucide.createIcons({ root: document.getElementById('cases-panel') });
  _updateCasesBulkUI();
  _updateCasesWidthSizer(sElems.map(e => e.text).concat(_bingoSuggestions.map(sg => sg.text)));
  if (panelEl && panelEl.offsetWidth !== prevPanelW) _adjustBingoGridSizes();
}

// Équivalent de _patchCellsAfterCheck() (cf buildSingleGrid) mais pour le panneau latéral "Cases" :
// cocher/décocher une case depuis la grille ne change JAMAIS son texte, son statut archivé, ni ses
// poignées de drag&drop (l'élément était déjà présent dans la grille avant le clic) — seule sa classe
// 'elem-checked' peut changer. Pas de reconstruction de <li> nécessaire, juste un toggle de classe.
// Panneau fermé : rien à patcher visuellement, mais il faut lever _casesPanelDirty comme le
// ferait renderElements() — sinon openCasesPanel() ne sait pas qu'un re-render est dû à la
// réouverture et affiche un état coché périmé (case cochée pendant que le panneau était fermé).
function _patchElementsListAfterCheck(elementId) {
  const panelEl = document.getElementById('cases-panel');
  if (panelEl && !panelEl.classList.contains('open')) { _casesPanelDirty = true; return; }
  const s = activeSubtheme();
  if (!s) return;
  const li = listActive.querySelector(`.element-item[data-id="${elementId}"]`);
  if (!li) return;
  const nonArchivedGrids = (s.grids || []).filter(gx => !gx.archived);
  const isCheckedInGrid = nonArchivedGrids.some(gx => gx.grid.some(c => c.elementId === elementId && c.checked));
  const el = (s.elements || []).find(e => e.id === elementId);
  const isChecked = isCheckedInGrid || !!(el && el.checked);
  li.classList.toggle('elem-checked', isChecked);
}

function buildElementItem(el, isArchived, nonArchivedGrids, visGrids) {
  const li = document.createElement('li');

  // Vérifier si cet élément est coché : dans une grille OU directement sur l'élément
  const isCheckedInGrid = nonArchivedGrids.some(
    gx => gx.grid.some(c => c.elementId === el.id && c.checked)
  );
  const isChecked = isCheckedInGrid || (!!el.checked && !isArchived);

  li.className = 'element-item' + (isArchived ? ' archived' : '') + (isChecked ? ' elem-checked' : '');
  li.dataset.id = el.id;
  li.title = 'Clic gauche : renommer';

  // Texte (peut wrapper librement), après la case à cocher (_addCasesSelCheck). Plus de menu ⋮ ni de
  // clic droit (retirés sur demande : Activer/Archiver/Supprimer passent par les cases cochées ;
  // "Ajouter à un preset" retiré avec, accepté par l'utilisateur).
  const content = document.createElement('span');
  content.className = 'element-item-content';
  li.appendChild(content);

  const span = document.createElement('span');
  span.className = 'element-text';
  span.textContent = el.text;
  span.style.cursor = 'text';
  content.appendChild(span);

  // Clic gauche sur la ligne : renommer la case
  li.addEventListener('click', (e) => {
    e.stopPropagation();
    startEditElement(el.id, span, e);
  });

  _addCasesSelCheck(li, el.id);
  return li;
}

function startEditElement(id, span, clickEvent) {
  const s = activeSubtheme();
  if (!s) return;
  const el = (s.elements || []).find(e => e.id === id);
  if (!el) return;

  const textarea = document.createElement('textarea');
  textarea.className = 'element-edit-input';
  textarea.textContent = el.text;
  textarea.maxLength = 80;

  const commit = () => {
    const newText = textarea.value.trim();
    if (newText) el.text = newText;
    _bingoSaveFolder(s.id);
    renderElements();
    // Seules les grilles affichant cette case changent (texte, badge NEW).
    if (!_bingoRebuildGridCells(_bingoGridIdsShowingElements(new Set([el.id])))) renderGrid();
  };

  textarea.addEventListener('blur', commit);
  textarea.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); textarea.blur(); }
    if (e.key === 'Escape') { textarea.value = el.text; textarea.blur(); }
  });

  const autoResize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
  };
  textarea.addEventListener('input', autoResize);

  // Curseur exactement au caractère cliqué (mesuré avant le remplacement) ; clic hors du texte
  // (marge de la ligne) : à la fin.
  const caret = clickEvent ? _tlCaretOffsetFromClick(span, clickEvent.clientX, clickEvent.clientY) : null;
  span.replaceWith(textarea);
  textarea.focus();
  autoResize();

  if (clickEvent) {
    const position = caret !== null ? caret : textarea.value.length;
    textarea.setSelectionRange(position, position);
  } else {
    textarea.select();
  }
}

// ──────────────────────────────────────────────
// Actions sur les éléments
// ──────────────────────────────────────────────
// Ajoute dans l'onglet affiché du panneau Cases : Actives, Archivées ou Suggestions (liste partagée).
function addElement() {
  const text = inputEl.value.trim();
  if (!text) return;

  const tab = document.querySelector('.elements-tabs .tab-btn.active')?.dataset.tab || 'active';
  if (tab === 'suggestions') {
    if (_addSuggestionText(text)) {
      inputEl.value = '';
      renderElements();
    }
    return;
  }

  const s = activeSubtheme();
  if (!s) return;
  if (!s.elements) s.elements = [];
  const newId = uid();
  s.elements.push({ id: newId, text });
  if (tab === 'archived') {
    if (!s.archivedElementIds) s.archivedElementIds = [];
    s.archivedElementIds.push(newId);
  }
  inputEl.value = '';
  _bingoSaveFolder(s.id);
  renderElements();
  // Une case tout juste créée n'est placée dans aucune cellule (jamais générée ni glissée
  // manuellement) : renderGrid() complet inutile ici, contrairement à delete/archive/restore
  // qui peuvent vider des cellules déjà affichées. Perceptible en rafale (plusieurs cases
  // ajoutées à la suite) : évite un reflow + reconstruction DOM complète par case.
}

function renderAllFolders() {
  renderFoldersPanelTree();
  renderGridsBreadcrumb();
  renderCurrentEventButton();
  if (btnNewGrid) btnNewGrid.disabled = !_localActiveFolderId || !_isFolderBingo(activeFolder());
  if (window.lucide) lucide.createIcons();
}

// ──────────────────────────────────────────────
// Rendu : libellé du gros bouton Chemin (chemin complet du dossier affiché)
// ──────────────────────────────────────────────
function renderGridsBreadcrumb() {
  const pathLabel = document.getElementById('path-dropdown-label');
  if (!pathLabel) return;
  const path = _localActiveFolderId ? getFolderPath(state.folders, _localActiveFolderId) : [];
  pathLabel.textContent = path.map(f => f.name).join(' \\ '); // Racine : icône seule, sans texte
}

// Dossiers et bingos archivés (cf archiveFolder) : toujours affichés, en grisé (classe is-archived) —
// plus de réglage Afficher/Masquer archives (supprimé 2026-11-30).

// Fil d'Ariane en haut des menus de choix de dossier (Chemin Bingo / Tier List, Dossier cible des
// presets, Emplacement des fenêtres) : même rendu que le cadre Dossiers ("Racine \ A \ B", le dernier
// = dossier ouvert dans le menu). Clic sur un élément précédent : onNavigate(id), null = Racine.
// stopPropagation : le menu est redessiné, le clic ne doit pas atteindre le document (fermeture).
// allowCurrent (menus Chemin) : le dernier élément est cliquable aussi (l'afficher sur la page).
function _menuBreadcrumbEl(path, onNavigate, allowCurrent = false) {
  const el = document.createElement('div');
  el.className = 'fp-icons-breadcrumb menu-breadcrumb';
  const addCrumb = (label, id, isLast) => {
    const c = document.createElement('span');
    c.className = 'fp-icons-crumb' + (isLast ? ' current' : '');
    if (isLast && allowCurrent) c.style.cursor = 'pointer';
    c.textContent = label;
    c.addEventListener('click', ev => { ev.stopPropagation(); if (!isLast || allowCurrent) onNavigate(id); });
    el.appendChild(c);
  };
  addCrumb('Racine', null, path.length === 0);
  path.forEach((f, i) => {
    const sep = document.createElement('span');
    sep.className = 'fp-icons-crumb-sep';
    sep.textContent = '\\';
    el.appendChild(sep);
    addCrumb(f.name, f.id, i === path.length - 1);
  });
  return el;
}

// ── Bouton Chemin (mode normal) : même navigation que le cadre Dossiers (demandé 2026-11-30) — fil
// d'Ariane "Racine \ …" en haut, seul le contenu du dossier ouvert (_pathMenuNavId) est listé. Clic sur
// un dossier : l'ouvre dans le menu ET l'affiche sur la page ; clic sur un bingo : l'affiche (le menu
// reste ouvert). Les dossiers bingo sont imbriqués (folder.folders), pas une liste plate avec parentId.
let _pathMenuNavId = null;
function _renderPathMenuRows(menu, rootFolders, resetPathExpansion) {
  menu.querySelectorAll('.tl-path-menu-row, .menu-breadcrumb').forEach(el => el.remove());
  const sortMode = _ensurePathMenuSortBtn(menu, 'bingoPathSortMode', () => _renderPathMenuRows(menu, state.folders));
  // Rangée du haut : bouton de tri seul (créée une seule fois ; le bouton Afficher/Masquer archives a été supprimé).
  let topRow = menu.querySelector('.path-menu-top-row');
  if (!topRow) {
    topRow = document.createElement('div');
    topRow.className = 'path-menu-top-row';
    topRow.appendChild(menu.querySelector('.path-menu-sort'));
    menu.prepend(topRow);
  }

  // Bingos à venir (non archivés, chemins complets, comme sur la page Dossiers) entre les boutons et les
  // dossiers, encadrés de séparateurs ; 3 lignes visibles puis scroll (CSS .path-menu-recent-list).
  menu.querySelector('.path-menu-recent-block')?.remove();
  const recent = _bingoRecentFolders();
  if (recent.length) {
    const block = document.createElement('div');
    block.className = 'path-menu-recent-block';
    const list = document.createElement('div');
    list.className = 'path-menu-recent-list';
    recent.forEach(f => {
      const row = document.createElement('div');
      row.className = 'tl-path-menu-row' + (f.id === _localActiveFolderId ? ' active' : '') + (f.archived ? ' is-archived' : '');
      const icon = document.createElement('span');
      icon.className = 'tl-path-menu-icon';
      icon.innerHTML = '<i data-lucide="grid-3x3"></i>';
      const name = document.createElement('span');
      name.className = 'tl-path-menu-name';
      name.textContent = getFolderPath(state.folders, f.id).map(x => x.name).join(' \\ ');
      row.appendChild(icon);
      row.appendChild(name);
      // Même comportement qu'une ligne bingo de l'arbre : ouvre ce bingo, le menu reste ouvert.
      row.addEventListener('click', () => { if (_localActiveFolderId !== f.id) switchFolder(f.id); });
      row.addEventListener('contextmenu', ev => { ev.preventDefault(); _openBingoFolderCtxMenu(f, ev, null); });
      list.appendChild(row);
    });
    const sepTop = document.createElement('div');
    sepTop.className = 'path-menu-sep';
    const sepBottom = document.createElement('div');
    sepBottom.className = 'path-menu-sep';
    block.appendChild(sepTop);
    block.appendChild(list);
    block.appendChild(sepBottom);
    topRow.after(block);
  }

  // À chaque ouverture (resetPathExpansion) : le menu s'ouvre sur le dossier actuel — le dossier
  // affiché s'il s'agit d'un dossier conteneur, sinon le dossier qui contient le bingo affiché.
  if (resetPathExpansion) {
    const shown = _localActiveFolderId ? findFolderById(rootFolders, _localActiveFolderId) : null;
    if (!shown) _pathMenuNavId = null;
    else if (!_isFolderBingo(shown)) _pathMenuNavId = shown.id;
    else { const p = getFolderPath(rootFolders, shown.id); _pathMenuNavId = p.length > 1 ? p[p.length - 2].id : null; }
  }
  const navFolder = _pathMenuNavId ? findFolderById(rootFolders, _pathMenuNavId) : null;
  if (!navFolder) _pathMenuNavId = null;

  // Ouvrir un dossier : dans le menu ET sur la page, Racine (null) comprise.
  const openFolder = id => {
    _pathMenuNavId = id;
    if ((_localActiveFolderId || null) !== (id || null)) switchFolder(id);
    _renderPathMenuRows(menu, rootFolders);
  };

  const crumb = _menuBreadcrumbEl(navFolder ? getFolderPath(rootFolders, navFolder.id) : [], openFolder, true);
  (menu.querySelector('.path-menu-recent-block') || topRow).after(crumb);

  const buildRow = folder => {
    const isBingo = _isFolderBingo(folder);
    const row = document.createElement('div');
    row.className = 'tl-path-menu-row' + (folder.id === _localActiveFolderId ? ' active' : '') + (folder.archived ? ' is-archived' : '');

    const icon = document.createElement('span');
    icon.className = 'tl-path-menu-icon';
    icon.innerHTML = isBingo ? '<i data-lucide="grid-3x3"></i>' : '<i data-lucide="folder"></i>';
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'tl-path-menu-name';
    name.textContent = folder.name;
    row.appendChild(name);

    // Seul un clic à l'extérieur du menu le referme (cf listener document plus bas).
    row.addEventListener('click', () => {
      if (isBingo) { if (_localActiveFolderId !== folder.id) switchFolder(folder.id); }
      else openFolder(folder.id);
    });
    // Clic droit : menu d'options de ce dossier (même menu que la page Dossiers), ouvert par-dessus le
    // menu Chemin qui reste ouvert (cf sous-menu dans _tlMakeCtxMenu).
    row.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      _openBingoFolderCtxMenu(folder, ev, null);
    });

    menu.appendChild(row);
  };

  const items = _sortFoldersList((navFolder ? navFolder.folders : rootFolders) || [], sortMode);
  items.forEach(buildRow);

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tl-path-menu-row';
    empty.style.cssText = 'opacity:0.6;cursor:default;';
    empty.textContent = 'Aucun dossier ici';
    menu.appendChild(empty);
  }
  if (window.lucide) lucide.createIcons({ root: menu });
}

// Tris proposés partout : [mode, libellé, icône Lucide]. Le bouton de tri affiche toujours l'icône
// et le libellé du mode choisi, précédé de "Trier par", et ouvre un menu déroulant (_openSortMenu).
// "Ancien→récent" ('updatedAt-asc') n'existe plus : un ancien choix mémorisé retombe sur 'updatedAt'.
const _SORT_MODES = [
  ['alpha', 'A→Z', 'arrow-down-a-z'],
  ['alpha-desc', 'Z→A', 'arrow-down-z-a'],
  ['updatedAt', 'Update', 'arrow-down-1-0'],
];
// Non placés (Tier List) : le mode "Manuel" en plus.
const _TL_UNPLACED_SORT_MODES = [['manual', 'Manuel', 'hand'], ..._SORT_MODES];

// Met le bouton de tri à jour (icône + libellé du mode), seulement si le mode a changé.
function _setSortBtn(btn, mode, modes = _SORT_MODES) {
  if (!btn || btn.dataset.sortMode === mode) return;
  const m = modes.find(x => x[0] === mode) || modes[0];
  btn.dataset.sortMode = mode;
  btn.innerHTML = `<i data-lucide="${m[2]}"></i> ${m[1]}`;
  if (window.lucide) lucide.createIcons({ root: btn });
}

// Menu déroulant sous un bouton de tri : un mode par ligne, le mode actif en couleur.
// Lignes construites à la main (pas addItem) : dans un menu Chemin, addItem fermerait le menu
// parent quand une fenêtre est ouverte derrière (ex. Dossier cible du modal Preset cases).
function _openSortMenu(btn, modes, current, onPick) {
  const { menu, close } = _tlMakeCtxMenu(btn, null);
  modes.forEach(([mode, label, icon]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'ctx-menu-item' + (mode === current ? ' ctx-active' : '');
    item.innerHTML = `<i data-lucide="${icon}"></i>${label}`;
    item.addEventListener('click', () => { close(); onPick(mode); });
    menu.appendChild(item);
  });
  _positionMenuBelow(menu, btn);
}

// "Trier par" + bouton de tri en haut du menu Chemin (Bingo, Tier List, Dossier cible des presets).
// Mémorisé dans le navigateur (comme le tri du panneau Dossiers, cf _folderSortMode) mais indépendant
// de lui. Créé une seule fois par menu, seul le bouton est mis à jour à chaque rendu. Retourne le mode.
function _ensurePathMenuSortBtn(menu, storageKey, rerender) {
  let btn = menu.querySelector('.path-menu-sort-btn');
  if (!btn) {
    const wrap = document.createElement('div');
    wrap.className = 'path-menu-sort';
    wrap.innerHTML = '<span class="sort-label">Trier par</span>';
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'path-menu-sort-btn';
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      _openSortMenu(btn, _SORT_MODES, _folderSortMode(storageKey), mode => {
        localStorage.setItem(storageKey, mode);
        rerender();
      });
    });
    wrap.appendChild(btn);
    menu.prepend(wrap);
  }
  const mode = _folderSortMode(storageKey);
  _setSortBtn(btn, mode);
  return mode;
}

const _btnPathDropdown = document.getElementById('btn-path-dropdown');
const _pathDropdownMenu = document.getElementById('path-dropdown-menu');
if (_btnPathDropdown && _pathDropdownMenu) {
  _btnPathDropdown.addEventListener('click', e => {
    e.stopPropagation();
    const isOpen = !_pathDropdownMenu.classList.contains('hidden');
    if (isOpen) {
      _pathDropdownMenu.classList.add('hidden');
    } else {
      _pathDropdownMenu.classList.remove('hidden');
      // Sous le gros bouton Chemin (aligné sur son bord gauche), pas à sa droite comme côté Tier List.
      const aRect = _btnPathDropdown.getBoundingClientRect();
      _pathDropdownMenu.style.left = aRect.left + 'px';
      _pathDropdownMenu.style.top = (aRect.bottom + 4) + 'px';
      _pathDropdownMenu.style.maxHeight = (window.innerHeight - aRect.bottom - 16) + 'px';
      requestAnimationFrame(() => {
        const rect = _pathDropdownMenu.getBoundingClientRect();
        if (rect.right > window.innerWidth - 8) _pathDropdownMenu.style.left = Math.max(8, window.innerWidth - 8 - rect.width) + 'px';
      });
      _renderPathMenuRows(_pathDropdownMenu, state.folders, true);
    }
  });
  _pathDropdownMenu.addEventListener('click', e => e.stopPropagation());
  // Redessin après une action de son sous-menu clic droit (ex. Archiver), cf _tlMakeCtxMenu.
  _pathDropdownMenu._rerender = () => _renderPathMenuRows(_pathDropdownMenu, state.folders);
  document.addEventListener('click', () => _pathDropdownMenu.classList.add('hidden'));
  // Clic droit : menu d'options du dossier affiché (même menu que la page Dossiers).
  _btnPathDropdown.addEventListener('contextmenu', e => {
    e.preventDefault();
    _pathDropdownMenu.classList.add('hidden');
    const f = activeFolder();
    if (f) _openBingoFolderCtxMenu(f, e, null);
  });
}

// Tri des dossiers dans les drawers Dossiers (bingo + tierlist) : toujours trié, pas de mode manuel
// (pas de drag&drop de réordonnancement — "Déplacer" dans le menu contextuel reste le seul moyen de
// changer un dossier de parent).
function _folderSortMode(key) {
  const mode = localStorage.getItem(key);
  if (mode === 'updatedAt-asc') return 'updatedAt'; // "Ancien→récent" supprimé
  return ['alpha', 'alpha-desc', 'updatedAt'].includes(mode) ? mode : 'alpha';
}
function _sortFoldersList(list, mode) {
  const sorted = list.slice();
  if (mode === 'updatedAt' || mode === 'updatedAt-asc') {
    sorted.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    if (mode === 'updatedAt-asc') sorted.reverse();
  } else {
    sorted.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
    if (mode === 'alpha-desc') sorted.reverse();
  }
  return sorted;
}

// Remonte updatedAt = Date.now() sur folderId et tous ses ancêtres (pour le tri "Date de modification").
function touchFolderChain(folderId) {
  if (!folderId) return;
  const now = Date.now();
  getFolderPath(state.folders, folderId).forEach(f => { f.updatedAt = now; });
}

// Aplatit récursivement l'arbre de dossiers pour trouver les plus récemment modifiés (archivés
// compris : filtrés ensuite selon Afficher/Masquer archives, cf _bingoRecentFolders).
function _flattenFoldersForRecent(folders) {
  const out = [];
  (folders || []).forEach(f => {
    out.push(f);
    out.push(..._flattenFoldersForRecent(f.folders));
  });
  return out;
}

// Parmi une liste de dossiers déjà triés par updatedAt décroissant, retire tout dossier qui est
// ancêtre d'un dossier déjà retenu — touchFolderChain() propage le même timestamp à toute la
// chaîne, donc sans ça un même événement de modification ferait apparaître plusieurs fois le même
// chemin (dossier, parent, grand-parent...) au lieu du seul dossier le plus profond concerné.
function _dedupeAncestorFolders(sorted, getAncestorIds) {
  const kept = [];
  const keptAncestorIds = new Set();
  for (const f of sorted) {
    if (keptAncestorIds.has(f.id)) continue; // f est déjà l'ancêtre d'un dossier plus profond retenu
    kept.push(f);
    getAncestorIds(f.id).forEach(id => keptAncestorIds.add(id));
  }
  return kept;
}

// Bingos à venir (page Dossiers et menu Chemin) : seuls les dossiers-bingo NON ARCHIVÉS (au moins une
// grille non archivée), du plus récent au plus ancien, sans limite.
function _bingoRecentFolders() {
  const ancestorIdsOf = id => getFolderPath(state.folders, id).slice(0, -1).map(f => f.id);
  const sorted = _flattenFoldersForRecent(state.folders)
    .filter(f => f.updatedAt && (f.grids || []).some(g => !g.archived) && !f.archived)
    // À updatedAt égal (même événement, propagé par touchFolderChain à toute la chaîne), le dossier
    // le plus profond doit être considéré en premier pour que la déduplication le retienne, lui.
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || ancestorIdsOf(b.id).length - ancestorIdsOf(a.id).length);
  return _dedupeAncestorFolders(sorted, ancestorIdsOf);
}

function _renderRecentFolderPaths() {
  const container = document.getElementById('folders-panel-recent');
  if (!container) return;
  container.innerHTML = '';
  // Sans limite : la liste affiche 3 lignes à la fois et scrolle pour les autres (CSS .fp-recent-list).
  // Toujours affiché, à hauteur fixe de 3 lignes même s'il y en a moins (ou aucune).
  const recent = _bingoRecentFolders();

  const title = document.createElement('div');
  title.className = 'fp-recent-title';
  title.textContent = 'Bingos à venir';
  container.appendChild(title);

  const list = document.createElement('div');
  list.className = 'fp-recent-list';
  recent.forEach(f => {
    const row = document.createElement('div');
    row.className = 'fp-recent-row';
    const icon = document.createElement('span');
    icon.className = 'fp-recent-icon';
    icon.innerHTML = '<i data-lucide="grid-3x3"></i>';
    const path = document.createElement('span');
    path.className = 'fp-recent-path';
    path.textContent = getFolderPath(state.folders, f.id).map(x => x.name).join(' \\ ');
    const ctxBtn = document.createElement('button');
    ctxBtn.className = 'fp-folder-ctx-btn';
    ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
    ctxBtn.title = 'Options';
    row.appendChild(icon);
    row.appendChild(path);
    row.appendChild(ctxBtn);
    row.addEventListener('click', e => {
      if (e.target === ctxBtn || ctxBtn.contains(e.target)) return;
      _homeGoToBingoFolder(f.id);
    });
    // Même menu d'options que les lignes de la liste Dossiers.
    ctxBtn.addEventListener('click', e => _openBingoFolderCtxMenu(f, e, row));
    row.addEventListener('contextmenu', e => { e.preventDefault(); _openBingoFolderCtxMenu(f, e, null); });
    list.appendChild(row);
  });
  container.appendChild(list);
  // renderFoldersPanelTree sort avant son propre scan Lucide quand le niveau courant est vide.
  if (window.lucide) lucide.createIcons({ root: container });
}

// Menu ⋮ / clic droit d'un dossier bingo — partagé entre la vue liste et la vue icônes.
function _openBingoFolderCtxMenu(f, e, anchor, openThisFolder, browseThisFolder) {
  e.stopPropagation();
  const { addItem, addSep } = _tlMakeCtxMenu(anchor, e);
  if (_isFolderBingo(f)) {
    // Dossier-bingo (contient des grilles) : Statistiques, Dupliquer, Archiver (juste sous Dupliquer),
    // Dupliquer et archiver (seulement s'il n'est pas déjà archivé), soirée en cours, puis le reste.
    addItem('bar-chart-2', 'Statistiques',       false, () => openBingoStatsModal(f));
    addItem('copy-plus', 'Dupliquer',            false, () => openDuplicateFolderModal(f.id));
    addItem(f.archived ? 'archive-restore' : 'archive', f.archived ? 'Désarchiver' : 'Archiver', false, () => archiveFolder(f.id));
    if (!f.archived) addItem('copy-plus', 'Dupliquer et archiver', false, () => openDuplicateFolderModalFull(f.id, true));
    const ceIsActive = state.currentEventFolderId === f.id;
    const ceLabel = ceIsActive ? 'Retirer soirée en cours' : 'Définir comme soirée en cours';
    addItem('party-popper', ceLabel,                  false, () => confirmSetCurrentEventFolder(f.id));
    addSep();
    addItem('pencil', 'Renommer',             false, () => openRenameFolderModal(f.id));
    addItem('move', 'Déplacer',            false, () => openMoveFolderModal(f.id));
    addItem('trash-2', 'Supprimer',           true,  () => confirmDelete(`le bingo "${f.name}"`, () => deleteFolder(f.id)));
    return;
  }
  // Dossier conteneur (pas de grilles directement) : Statistiques puis menu épuré, jamais de soirée en cours.
  addItem('bar-chart-2', 'Statistiques',       false, () => openBingoStatsModal(f));
  addSep();
  addItem('pencil', 'Renommer',             false, () => openRenameFolderModal(f.id));
  addItem('move', 'Déplacer',            false, () => openMoveFolderModal(f.id));
  addItem(f.archived ? 'archive-restore' : 'archive', f.archived ? 'Désarchiver' : 'Archiver', false, () => archiveFolder(f.id));
  addItem('trash-2', 'Supprimer',           true,  () => confirmDelete(`le dossier "${f.name}" et tout son contenu`, () => deleteFolder(f.id)));
}

// Fil d'Ariane du panneau Dossiers Bingo — navigue via _foldersNavFolderId (niveau courant).
function _renderFoldersBreadcrumb(onNavigate) {
  const crumbContainer = document.getElementById('fp-icons-breadcrumb');
  if (!crumbContainer) return { currentFolder: null, path: [] };

  const currentFolder = _foldersNavFolderId ? findFolderById(state.folders, _foldersNavFolderId) : null;
  if (_foldersNavFolderId && !currentFolder) _foldersNavFolderId = null;
  const path = _foldersNavFolderId ? getFolderPath(state.folders, _foldersNavFolderId) : [];

  crumbContainer.innerHTML = '';
  const rootCrumb = document.createElement('span');
  rootCrumb.className = 'fp-icons-crumb' + (path.length === 0 ? ' current' : '');
  rootCrumb.textContent = 'Racine';
  rootCrumb.addEventListener('click', () => { if (path.length) { _foldersNavFolderId = null; onNavigate(); } });
  crumbContainer.appendChild(rootCrumb);
  path.forEach((f, i) => {
    const sep = document.createElement('span');
    sep.className = 'fp-icons-crumb-sep';
    sep.textContent = '\\';
    crumbContainer.appendChild(sep);
    const crumb = document.createElement('span');
    const isLast = i === path.length - 1;
    crumb.className = 'fp-icons-crumb' + (isLast ? ' current' : '');
    crumb.textContent = f.name;
    if (!isLast) crumb.addEventListener('click', () => { _foldersNavFolderId = f.id; onNavigate(); });
    crumbContainer.appendChild(crumb);
  });

  return { currentFolder, path };
}

// Vue liste du panneau Dossiers Bingo, façon Explorateur de fichiers en mode "Liste" : lignes
// plates du seul niveau courant (_foldersNavFolderId), plus
// d'arborescence dépliable — double-clic descend d'un niveau, le fil d'Ariane remonte.
// Reconstruire le panneau Dossiers Bingo est coûteux sur beaucoup de dossiers (tri par
// getFolderPath/ancestorIdsOf, cf _renderRecentFolderPaths) : inutile de le faire quand la page
// Dossiers n'est pas affichée. Rattrapé par _renderFoldersPage() à la navigation (même principe
// que _casesPanelDirty pour le panneau Cases).
let _foldersPanelTreeDirty = false;
function renderFoldersPanelTree() {
  if (_currentPage !== 'folders') {
    _foldersPanelTreeDirty = true;
    return;
  }
  _foldersPanelTreeDirty = false;
  const container = document.getElementById('folders-panel-tree');
  if (!container) return;

  _renderRecentFolderPaths();

  container.innerHTML = '';

  const sortMode = _folderSortMode('bingoFoldersSortMode');
  _setSortBtn(document.getElementById('folders-sort-btn'), sortMode);

  const { currentFolder } = _renderFoldersBreadcrumb(renderFoldersPanelTree);

  const listSource = currentFolder ? (currentFolder.folders || []) : (state.folders || []);
  const items = _sortFoldersList(listSource, sortMode);

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'fp-empty';
    empty.textContent = 'Aucun dossier ici.';
    container.appendChild(empty);
    return;
  }

  items.forEach(f => {
    const isActive = f.id === _localActiveFolderId;
    const isBingoFolder = _isFolderBingo(f);

    const row = document.createElement('div');
    row.className = 'fp-folder-row' + (isBingoFolder ? ' fp-list-item' : '') + (isActive ? ' active' : '') + (f.archived ? ' is-archived' : '');
    row.dataset.folderId = f.id;

    const icon = document.createElement('span');
    icon.className = 'fp-folder-icon';
    icon.innerHTML = isBingoFolder ? '<i data-lucide="grid-3x3"></i>' : '<i data-lucide="folder"></i>';

    const name = document.createElement('span');
    name.className = 'fp-folder-name';
    name.textContent = f.name;

    const ctxBtn = document.createElement('button');
    ctxBtn.className = 'fp-folder-ctx-btn';
    ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
    ctxBtn.title = 'Options';

    row.appendChild(icon);
    row.appendChild(name);
    row.appendChild(ctxBtn);

    // Autre bingo : switchFolder charge et rend, _switchPage ne doit pas le refaire.
    const openThisFolder = () => {
      if (_localActiveFolderId !== f.id) { _switchPage('bingo', true); switchFolder(f.id); }
      else _switchPage('bingo');
    };

    // Simple clic : même règle que la vue icônes — un dossier-bingo s'ouvre directement, un dossier
    // conteneur pur descend d'un niveau.
    row.addEventListener('click', e => {
      if (e.target === ctxBtn || ctxBtn.contains(e.target)) return;
      container.querySelectorAll('.fp-folder-row.selected').forEach(r => r.classList.remove('selected'));
      row.classList.add('selected');
      if (isBingoFolder) openThisFolder();
      else { _foldersNavFolderId = f.id; renderFoldersPanelTree(); }
    });

    const browseThisFolder = () => { _foldersNavFolderId = f.id; renderFoldersPanelTree(); };
    const openFolderMenu = (e, anchor) => _openBingoFolderCtxMenu(f, e, anchor, openThisFolder, browseThisFolder);
    ctxBtn.addEventListener('click', e => openFolderMenu(e, row));
    row.addEventListener('contextmenu', e => { e.preventDefault(); openFolderMenu(e, null); });

    container.appendChild(row);
  });

  if (window.lucide) lucide.createIcons({ root: container.closest('.fp-tree-frame') || container });
}

// ── Page d'accueil unique (fusion Accueil + Dossiers) : colonnes Bingo et Tier List
// affichées côte à côte en permanence, plus de notion d'onglet actif. ──
function _renderFoldersPage() {
  renderFoldersPanelTree();
  tlRenderList();
  _homeRenderHero();
  const pageFolders = document.getElementById('page-folders');
  if (window.lucide) lucide.createIcons(pageFolders ? { root: pageFolders } : undefined);
}

// Ouvre la page Dossiers (le paramètre tab est ignoré : les deux colonnes sont toujours visibles,
// conservé pour compat avec les call sites existants qui précisaient un onglet).
function openFoldersPage(tab) {
  _switchPage('folders');
  saveUserPrefs({ activePage: 'folders' });
}

// Stub de compat : ancien nom encore appelé depuis un call site historique.
function openTlSidebar() { openFoldersPage('tierlist'); }

// "+ Bingo" (petit bouton du cadre Dossiers Bingo) : même mécanisme que "Nouveau Bingo" sur l'ancienne
// page d'accueil (_homeNewGridAfterFolder) — la modal "Nouveau dossier" affiche en plus sa section
// grille, dossier + première grille créés en une seule action. Emplacement prérempli = chemin affiché
// dans la colonne Dossiers Bingo ; après création, on part sur la page Bingo, sur le nouveau bingo
// (cf confirmNewTheme). Le "+ Template" du cadre Dossiers Tier List est câblé plus bas (tlOpenNewTemplateModal).
document.getElementById('btn-new-bingo-folder-small').addEventListener('click', () => {
  _homeNewGridAfterFolder = true;
  openNewThemeModal(_foldersNavFolderId || null, true);
});

// Corbeille : un bouton par colonne, câblé directement (plus de bouton Archives).
document.getElementById('folders-page-btn-trash-bingo').addEventListener('click', openTrashUnified);
document.getElementById('folders-page-btn-trash-tl').addEventListener('click', tlOpenTrashUnified);

function renderThemesList() {
  renderAllFolders();
}

function renderSubthemesList() {
  renderAllFolders();
}


function getVisibleGrids() {
  const s = activeSubtheme();
  if (!s) return [];
  const activeGrids = s.grids.filter(x => !x.archived);
  if (activeGrids.length === 0) return [];

  // Nettoyer les ids sélectionnés qui n'existent plus (et appliquer la limite d'affichage)
  _selectedGridIds = _selectedGridIds.filter(id => activeGrids.some(x => x.id === id)).slice(0, MAX_VISIBLE_GRIDS);

  // Retourner dans l'ordre de _selectedGridIds, filtré par grilles existantes
  return _selectedGridIds.map(id => activeGrids.find(x => x.id === id)).filter(Boolean);
}


// ──────────────────────────────────────────────
// Grilles (dans le thème actif)
// ──────────────────────────────────────────────
const MIN_SIZE = 3;
const MAX_SIZE = 5;

// targetFolderId : bingo visé (ex. bingo tout juste créé via "+ Bingo") — par défaut le dossier actif.
// S'il n'est pas le dossier actif, ni la sélection de grilles ni l'affichage Bingo ne sont touchés.
// Toujours un id, résolu ici : chaque _bingoSaveIndex() redéclenche le listener d'index en synchrone,
// qui recrée les objets dossiers — une référence gardée par l'appelant serait périmée (grilles perdues).
// gridSize : taille imposée (premières grilles d'un nouveau bingo = 5x5), sinon celle de defaultGrid.
function createGrid(name, targetFolderId = null, gridSize = null) {
  const s = targetFolderId ? findFolderById(state.folders, targetFolderId) : activeSubtheme();
  if (!s) return;
  const isActive = s.id === _localActiveFolderId;
  // Un dossier conteneur (type 'folder') ne peut jamais recevoir de grille directement — seul un
  // Bingo (type 'bingo') le peut. Garde centrale : protège tous les points d'entrée UI (+ Grille,
  // menu contextuel, empty states...) même s'ils ne vérifient pas eux-mêmes le type.
  if (!_isFolderBingo(s)) return;
  const g = defaultGrid(name);
  if (gridSize) g.gridSize = gridSize;
  // Initialiser toujours MAX_SIZE² cases pour permettre la restauration lors d'un ré-agrandissement
  g.grid  = Array.from({ length: MAX_SIZE * MAX_SIZE }, () => ({ elementId: null, checked: false, color: null }));
  s.grids.push(g);
  s.activeGridId = g.id;
  // Sélectionner automatiquement la nouvelle grille
  if (isActive && !_selectedGridIds.includes(g.id)) {
    _selectedGridIds.unshift(g.id);
    saveLocalSelectedGrids(_selectedGridIds);
  }
  touchFolderChain(s.id);
  // Ajouter une grille à un bingo archivé le désarchive (avec ses parents archivés) — champ d'index,
  // sauvé par _bingoSave ci-dessous ; les listes de dossiers sont redessinées pour le refléter.
  const unarchived = _unarchiveFolderChain(s.id);
  // touchFolderChain propage updatedAt (champ d'index) à toute la chaîne d'ancêtres — en plus du
  // contenu lourd du dossier (nouvelle grille), l'index doit donc être réécrit aussi, sinon "Récents"
  // n'y verrait jamais cette modification (même règle que Tier List, tlSave() appelle toujours
  // tlSaveIndex() en plus de tlSaveGroup()).
  _bingoSave(s.id);
  if (unarchived) renderAllFolders();
  if (!isActive) return;
  renderGridsList();
  renderGrid();
}

function getGlobalCheckedElementIds(t) {
  // Parcourir uniquement les grilles du sous-thème actif (validation par sous-thème)
  const checked = new Set();
  const s = activeSubtheme();
  if (!s) return checked;
  const archivedIds = (s && s.archivedElementIds) ? s.archivedElementIds : [];
  (s.grids || []).filter(gx => !gx.archived).forEach(gx => {
    gx.grid.forEach(c => {
      if (c.checked && c.elementId && !archivedIds.includes(c.elementId)) {
        checked.add(c.elementId);
      }
    });
  });
  // Inclure les IDs validés persistants (conservés même après vidage)
  (s.persistentCheckedIds || []).forEach(id => {
    if (!archivedIds.includes(id)) checked.add(id);
  });
  return checked;
}

async function deleteGrid(id) {
  const s = activeSubtheme();
  if (!s) return;
  const t = activeTheme();
  const g = s.grids.find(g => g.id === id);
  if (g) await trashPush({ type: 'grid', folderId: s.id, themeId: t?.id, subthemeId: s.id, data: JSON.parse(JSON.stringify(g)) });
  s.grids = s.grids.filter(g => g.id !== id);
  if (s.activeGridId === id) {
    const remaining = s.grids.filter(g => !g.archived);
    s.activeGridId = remaining.length > 0 ? remaining[0].id : null;
  }
  if (getMainGridId(s.id) === id) setMainGridId(s.id, null);
  touchFolderChain(s.id);
  _bingoSave(s.id); // touchFolderChain touche updatedAt (index) — cf commentaire dans createGrid
  renderGridsList();
  renderGrid();
}

function renameGrid(id, newName) {
  const s = activeSubtheme();
  const g = s?.grids.find(g => g.id === id);
  if (g && newName.trim()) { g.name = newName.trim(); g.title = newName.trim(); if (s) touchFolderChain(s.id); }
  if (s) {
    _bingoSave(s.id); // renameGrid touche aussi g.name/g.title dans l'index (allégé mais présent)
  }
  renderGridsList();
  renderGrid();
}

// Le rendu visuel des grilles (cocher/afficher, ⋮ options) se fait dans le modal "Grilles"
// (_renderGridsModalList) — cette fonction ne fait plus que garder l'état
// à jour (breadcrumb, bouton soirée en cours, nettoyage des sélections obsolètes).
function renderGridsList() {
  renderGridsBreadcrumb();
  _updateBingoHeroCeBtn();
  const s = activeSubtheme();
  if (!s) return;
  const activeGrids = s.grids.filter(g => !g.archived);
  // Nettoyer les ids sélectionnés obsolètes (grilles supprimées/archivées)
  _selectedGridIds = _selectedGridIds.filter(id => activeGrids.some(x => x.id === id));
  // Modal Grilles ouvert : sa liste suit les créations/renommages/suppressions.
  if (!document.getElementById('modal-grids')?.classList.contains('hidden')) _renderGridsModalList();
}


// ──────────────────────────────────────────────
// Grille — actions
// ──────────────────────────────────────────────
function generateOneGrid(t, g, fillOnlyEmpty = false) {
  if (_bingoEditLocked()) return false;
  const n = g.gridSize;
  const cellCount = n * n;
  const s = activeSubtheme();
  const archivedIds = (s && s.archivedElementIds) ? s.archivedElementIds : [];
  const sElems = (s && s.elements) ? s.elements : [];
  const active = sElems.filter(e => !archivedIds.includes(e.id));

  // S'assurer que le tableau est au moins de taille MAX_SIZE² pour préserver les cases cachées
  const maxCells = MAX_SIZE * MAX_SIZE;
  while (g.grid.length < maxCells) g.grid.push({ elementId: null, checked: false, color: null });

  if (fillOnlyEmpty) {
    // Ne remplir que les cases vides (elementId === null)
    const emptyIndices = [];
    const usedIds = new Set();

    for (let i = 0; i < cellCount; i++) {
      if (!g.grid[i]) {
        emptyIndices.push(i);
      } else if (g.grid[i].elementId === null) {
        emptyIndices.push(i);
      } else {
        // Vérifier que l'élément existe toujours
        const elemExists = sElems.some(el => el.id === g.grid[i].elementId);
        if (elemExists) {
          usedIds.add(g.grid[i].elementId);
        } else {
          // L'élément a été supprimé, marquer la case comme vide
          g.grid[i].elementId = null;
          emptyIndices.push(i);
        }
      }
    }

    if (emptyIndices.length === 0) return false;

    // Créer un pool d'éléments disponibles (non utilisés)
    const available = active.filter(e => !usedIds.has(e.id));
    if (available.length < emptyIndices.length) return false;

    const pool = shuffle(available).slice(0, emptyIndices.length);
    const globalChecked = getGlobalCheckedElementIds(s);

    // Remplir uniquement les cases vides
    emptyIndices.forEach((idx, poolIdx) => {
      g.grid[idx] = {
        elementId: pool[poolIdx] ? pool[poolIdx].id : null,
        checked: pool[poolIdx] ? globalChecked.has(pool[poolIdx].id) : false,
        color: null,
      };
    });
  } else {
    // Mode normal : remplacer toutes les cases visibles
    if (active.length < cellCount) return false;
    const pool = shuffle(active).slice(0, cellCount);
    const globalChecked = getGlobalCheckedElementIds(s);
    for (let i = 0; i < cellCount; i++) {
      g.grid[i] = {
        elementId: pool[i] ? pool[i].id : null,
        checked: pool[i] ? globalChecked.has(pool[i].id) : false,
        color: null,
      };
    }
  }
  return true;
}

function changeSize(delta) {
  const t = activeTheme();
  if (!t || _bingoEditLocked()) return;
  const grids = getVisibleGrids();
  if (grids.length === 0) return;
  // Redimensionner toutes les grilles affichées ensemble, à partir de la taille de la première
  const newSize = grids[0].gridSize + delta;
  if (newSize < MIN_SIZE || newSize > MAX_SIZE) return;

  grids.forEach(g => {
    g.gridSize = newSize;
    // Garde défensive : g.grid peut être absent/tronqué si le dossier actif vient tout juste
    // d'être activé et que le chargement à la demande (_bingoEnsureSeasonLoaded) n'a pas encore
    // fini — la grille n'a alors que ses métadonnées allégées venues de l'index (pas de grid[]).
    // Chemin normalement jamais atteint (les boutons +/- restent utilisables pendant ce court
    // round-trip), mais un TypeError ici casserait le redimensionnement sans rien afficher.
    // Même pattern que migrateState() pour l'ancien format (ligne ~765).
    if (!g.grid) g.grid = [];
    // S'assurer que le tableau est toujours de taille MAX_SIZE² — on ne tronque jamais
    while (g.grid.length < MAX_SIZE * MAX_SIZE) {
      g.grid.push({ elementId: null, checked: false, color: null });
    }
  });

  _bingoSaveFolder(activeSubtheme().id);
  renderGrid();
}


// Taille du texte des cases ajustée automatiquement : la plus grande police pour laquelle tout le
// texte tient dans la case, sans jamais couper un mot (cf .bingo-cell-word). Calcul arithmétique :
// largeur de chaque mot mesurée une fois au canvas à 100px puis mise à l'échelle, retour à la ligne
// "glouton" simulé comme le fait le navigateur, recherche dichotomique de la taille. Une seule
// lecture de layout pour toutes les cases, aucune boucle d'essais dans le DOM.
const _CELL_LINE_HEIGHT = 1.2; // = line-height de .bingo-cell
const _CELL_FIT_MARGIN = 0.96; // marge de sécurité (arrondis subpixel du navigateur)
let _cellMeasureCtx = null;
const _cellWordWidthCache = new Map(); // mot → largeur en px à 100px de police
function _cellTextWidth100(str) {
  let w = _cellWordWidthCache.get(str);
  if (w === undefined) {
    if (!_cellMeasureCtx) {
      _cellMeasureCtx = document.createElement('canvas').getContext('2d');
      _cellMeasureCtx.font = '400 100px Arial, sans-serif'; // = police de .bingo-cell
    }
    w = _cellMeasureCtx.measureText(str).width;
    _cellWordWidthCache.set(str, w);
  }
  return w;
}
function _fitCellFontPx(words, W, H) {
  const widths = words.map(_cellTextWidth100);
  const space = _cellTextWidth100(' ');
  const maxWord = Math.max(...widths);
  // Borne haute : le mot le plus long tient sur la largeur, une ligne tient sur la hauteur.
  let hi = Math.min(W * 100 / maxWord, H / _CELL_LINE_HEIGHT);
  let lo = 4;
  if (hi <= lo) return lo;
  const fits = f => {
    const k = f / 100;
    let lines = 1;
    let lineW = widths[0] * k;
    for (let i = 1; i < widths.length; i++) {
      const next = lineW + (space + widths[i]) * k;
      if (next <= W) lineW = next;
      else { lines++; lineW = widths[i] * k; }
    }
    return lines * f * _CELL_LINE_HEIGHT <= H;
  };
  if (fits(hi)) return hi;
  for (let it = 0; it < 16; it++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid; else hi = mid;
  }
  return lo;
}
// root : limite l'ajustement à une partie des grilles (ex. une grille dont seules les cases ont été
// reconstruites, cf _bingoRebuildGridCells) — par défaut toutes les grilles affichées.
function _fitBingoCellTexts(root = gridWrapper) {
  // Lecture groupée de toutes les dimensions d'abord (un seul reflow), écriture ensuite.
  const jobs = [];
  root.querySelectorAll('.bingo-cell > .bingo-cell-text').forEach(textEl => {
    const cell = textEl.parentElement;
    // Grilles secondaires : texte masqué par CSS (font-size:0 !important), rien à ajuster.
    if (cell.closest('.grid-wrapper-secondary-col')) return;
    const cs = getComputedStyle(cell);
    const W = (cell.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * _CELL_FIT_MARGIN;
    const H = (cell.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) * _CELL_FIT_MARGIN;
    jobs.push([textEl, W, H]);
  });
  jobs.forEach(([textEl, W, H]) => {
    if (W <= 0 || H <= 0) return; // page masquée : rattrapé au prochain _adjustBingoGridSizes()
    const words = Array.from(textEl.children, w => w.textContent);
    if (!words.length) return;
    textEl.style.fontSize = Math.floor(_fitCellFontPx(words, W, H) * 10) / 10 + 'px';
  });
}

let _clearCellCallback = null;
function openClearCellConfirm(label, callback) {
  _clearCellCallback = callback;
  document.getElementById('modal-clear-msg').textContent = `Vider la case ${label} ?`;
  document.getElementById('modal-confirm-clear').classList.remove('hidden');
}

// Mise à jour ciblée du DOM après avoir coché/décoché une case, SANS reconstruire toute la grille
// (renderGrid() recrée normalement chaque cellule de chaque grille visible à chaque clic — coûteux
// sur machine lente). Utilisée à chaque clic, y compris quand une ligne de bingo apparaît ou
// disparaît (aucune taille ne change dans ce cas, cf le click handler).
// Doit rester strictement équivalente à ce que buildSingleGrid() aurait produit pour les classes
// 'checked'/'bingo-line'/title sur les cellules concernées, dans TOUTES les grilles visibles (cocher
// une case coche le même elementId dans toutes les grilles du dossier, cf le click handler).
function _patchCellsAfterCheck(elementId) {
  const visibleGrids = getVisibleGrids();
  const lastCheckedId = _bingoLastCheckedElementId(activeSubtheme());
  visibleGrids.forEach(gx => {
    const wrapperEl = gridWrapper.querySelector(`.grid-view-wrapper[data-grid-id="${gx.id}"]`);
    if (!wrapperEl) return;
    const n = gx.gridSize;
    const cells = gx.grid.slice(0, n * n);
    const { indices: bingoIndices } = getBingoResult(n, cells);
    cells.forEach((cell, i) => {
      if (!cell.elementId) return;
      const div = wrapperEl.querySelector(`.bingo-cell[data-index="${i}"]`);
      if (!div) return;
      div.classList.toggle('checked', !!cell.checked);
      div.classList.toggle('bingo-line', bingoIndices.has(i));
      div.classList.toggle('last-checked', !!cell.checked && cell.elementId === lastCheckedId);
      if (cell.elementId === elementId) {
        const gridLocked = _bingoEditLocked();
        div.title = cell.checked ? 'Désactiver cette case' : 'Valider cette case' + (!gridLocked ? ' · Clic droit : vider' : '');
      }
    });
  });
}

// Dernière case validée (contour blanc, commun à tous les utilisateurs) : persistentCheckedIds est
// déjà dans l'ordre de validation (ajout en fin au cochage, retrait au décochage, cf le click handler
// de buildSingleGrid). On remonte depuis la fin jusqu'à une case encore cochée dans une grille non
// archivée — décocher la dernière reporte donc le contour sur l'avant-dernière.
function _bingoLastCheckedElementId(s) {
  if (!s) return null;
  const ids = s.persistentCheckedIds || [];
  const grids = (s.grids || []).filter(gx => !gx.archived && gx.grid);
  for (let k = ids.length - 1; k >= 0; k--) {
    const id = ids[k];
    if (grids.some(gx => gx.grid.slice(0, gx.gridSize * gx.gridSize).some(c => c.checked && c.elementId === id))) return id;
  }
  return null;
}

function buildSingleGrid(t, g, isActive, totalGrids = 1, isSecondary = false) {
  const n = g.gridSize;
  const s = activeSubtheme();
  const { indices: bingoIndices, lines: bingoLines } = getBingoResult(n, g.grid.slice(0, n * n));
  const prevEpisodeTexts = _localShowNewBadge ? _previousEpisodeActiveTextSet(s) : null;
  const lastCheckedId = _bingoLastCheckedElementId(s);

  const wrapper = document.createElement('div');
  wrapper.className = 'grid-view-wrapper';
  wrapper.dataset.gridId = g.id;
  if (s && getMainGridId(s.id) === g.id) wrapper.classList.add('grid-view-wrapper-main');

  // Titre de grille éditable (synchronisé avec le nom de l'onglet)
  const titleRow = document.createElement('div');
  titleRow.className = 'grid-view-title-row';
  const titleInput = document.createElement('input');
  titleInput.type = 'text';
  titleInput.className = 'grid-view-title-input';
  titleInput.placeholder = g.name;
  titleInput.value = g.title || g.name;
  titleInput.maxLength = 60;
  titleInput.title = 'Renommer la grille';
  const _syncTitleInputSize = () => {
    titleInput.size = Math.max(1, (titleInput.value || titleInput.placeholder || '').length);
  };
  _syncTitleInputSize();
  titleInput.addEventListener('input', () => {
    _syncTitleInputSize();
    const sNow = activeSubtheme();
    if (!sNow) return;
    const gNow = sNow.grids.find(x => x.id === g.id);
    if (!gNow) return;
    const val = titleInput.value.trim();
    gNow.title = val;
    gNow.name = val || gNow.name;
  });
  titleInput.addEventListener('change', () => {
    const sNow = activeSubtheme();
    if (!sNow) return;
    const gNow = sNow.grids.find(x => x.id === g.id);
    if (!gNow) return;
    const val = titleInput.value.trim();
    if (val) { gNow.title = val; gNow.name = val; }
    // g.title/g.name sont dupliqués dans les métadonnées allégées de l'index (liste "Grilles",
    // breadcrumb) — les deux noeuds doivent être réécrits.
    _bingoSave(sNow.id);
    renderGridsList();
  });
  titleRow.appendChild(titleInput);

  // Étoile "grille principale" à côté du titre — même action que l'étoile du menu Grilles.
  const isMainGrid = !!s && getMainGridId(s.id) === g.id;
  const titleStar = document.createElement('button');
  titleStar.type = 'button';
  titleStar.className = 'grid-title-main-btn' + (isMainGrid ? ' active' : '');
  titleStar.innerHTML = '<i data-lucide="star"></i>';
  titleStar.addEventListener('click', () => {
    const sNow = activeSubtheme();
    if (!sNow) return;
    setMainGridId(sNow.id, (getMainGridId(sNow.id) === g.id) ? _MAIN_GRID_NONE : g.id);
    renderGrid();
  });
  titleRow.appendChild(titleStar);

  const gridLocked = _bingoEditLocked();

  wrapper.appendChild(titleRow);

  const gridEl = document.createElement('div');
  gridEl.className = 'bingo-grid';
  gridEl.title = '';
  gridEl.style.gridTemplateColumns = `repeat(${n}, 1fr)`;

  // On n'itère que sur les n×n premières cases (le tableau peut être plus grand
  // pour préserver les cases cachées lors d'une réduction temporaire de taille)
  const visibleCells = g.grid.slice(0, n * n);
  visibleCells.forEach((cell, i) => {
    const div = document.createElement('div');
    div.className = 'bingo-cell';
    div.dataset.index = i;

    if (!cell.elementId) {
      div.classList.add('empty');
      div.textContent = '—';
    } else {
      const el = (s && s.elements ? s.elements : []).find(e => e.id === cell.elementId);
      const cellText = el ? el.text : '?';
      // Un <span> nowrap par mot : un mot n'est jamais coupé sur deux lignes. Taille de police
      // fixée ensuite par _fitBingoCellTexts(), une fois la taille réelle des cases connue.
      const textEl = document.createElement('span');
      textEl.className = 'bingo-cell-text';
      // Un "mot" fait uniquement de ponctuation (ex. le "!" de "là !") est collé à son voisin par une
      // espace insécable, pour ne jamais se retrouver seul sur une ligne : au mot précédent, sauf
      // ponctuation ouvrante (« ( [ …) ou en début de texte, collée au mot suivant.
      const cellWords = [];
      let pendingOpen = '';
      cellText.split(/\s+/).filter(Boolean).forEach(tok => {
        if (/^[^\p{L}\p{N}]+$/u.test(tok)) {
          if (!cellWords.length || /^[«(\[{¿¡“‘"']+$/.test(tok)) pendingOpen += tok + ' ';
          else cellWords[cellWords.length - 1] += ' ' + tok;
          return;
        }
        cellWords.push(pendingOpen + tok);
        pendingOpen = '';
      });
      if (pendingOpen) {
        if (cellWords.length) cellWords[cellWords.length - 1] += ' ' + pendingOpen.trim();
        else cellWords.push(pendingOpen.trim());
      }
      cellWords.forEach((word, wi) => {
        if (wi > 0) textEl.appendChild(document.createTextNode(' '));
        const wordEl = document.createElement('span');
        wordEl.className = 'bingo-cell-word';
        wordEl.textContent = word;
        textEl.appendChild(wordEl);
      });
      div.appendChild(textEl);
      if (cell.checked)        div.classList.add('checked');
      if (bingoIndices.has(i)) div.classList.add('bingo-line');
      if (cell.checked && cell.elementId === lastCheckedId) div.classList.add('last-checked');
      if (prevEpisodeTexts && el && !prevEpisodeTexts.has((el.text || '').trim().toLowerCase())) {
        const newBadge = document.createElement('span');
        newBadge.className = 'bingo-cell-new-badge';
        newBadge.textContent = 'NEW';
        div.appendChild(newBadge);
      }

      div.title = isSecondary ? '' : (cell.checked ? 'Désactiver cette case' : 'Valider cette case' + (!gridLocked ? ' · Clic droit : vider' : ''));
      if (!isSecondary) div.addEventListener('click', () => {
        if (!cell.elementId) return;
        const newChecked = !cell.checked;
        const tNow = activeTheme();
        const sNow = activeSubtheme();
        if (tNow && sNow) {
          (sNow.grids || []).filter(gx => !gx.archived).forEach(gx => {
            const matchCell = gx.grid.find(c => c.elementId === cell.elementId);
            if (matchCell) matchCell.checked = newChecked;
          });
          const elObj = (sNow.elements || []).find(e => e.id === cell.elementId);
          if (elObj) elObj.checked = newChecked;
          // Synchroniser persistentCheckedIds
          if (!sNow.persistentCheckedIds) sNow.persistentCheckedIds = [];
          if (newChecked) {
            if (!sNow.persistentCheckedIds.includes(cell.elementId)) sNow.persistentCheckedIds.push(cell.elementId);
          } else {
            sNow.persistentCheckedIds = sNow.persistentCheckedIds.filter(id => id !== cell.elementId);
          }
          touchFolderChain(sNow.id);
        }
        // Cocher une case : contenu lourd du dossier actif seul (_bingoSaveFolder), JAMAIS l'index —
        // action la plus fréquente de l'app, une écriture index par case doublerait le trafic Firebase
        // sur ce chemin (même philosophie que les sliders qui n'écrivent qu'au relâchement, pas à
        // chaque input). touchFolderChain ci-dessus met à jour updatedAt seulement en mémoire ; "Récents"
        // se resynchronise dès la prochaine action qui écrit réellement l'index (créer/renommer/etc).
        // AUCUN autre dossier-bingo (ex. un épisode frère chargé pour NEW/Stats) n'est jamais transmis
        // à un .set(), même si plusieurs sont en mémoire en même temps (cf plan §2, point central).
        if (!sNow) return;
        _bingoSaveFolder(sNow.id);
        // Toujours une mise à jour ciblée des seules cellules affectées (cf _patchCellsAfterCheck),
        // jamais de reconstruction de la grille : cocher une case, même en complétant ou cassant une
        // ligne de bingo, ne change ni la taille des cases ni celle du texte. Les effets BINGO
        // (son/confettis), d'habitude déclenchés par renderGrid(), le sont donc ici —
        // triggerBingoEffectIfNew ne réagit que si le nombre de lignes d'une grille a augmenté.
        _patchCellsAfterCheck(cell.elementId);
        _patchElementsListAfterCheck(cell.elementId);
        getVisibleGrids().forEach(gx => {
          triggerBingoEffectIfNew(gx.id, getBingoResult(gx.gridSize, gx.grid.slice(0, gx.gridSize * gx.gridSize)).lines.length);
        });
      });

      if (!gridLocked && !isSecondary) {
        div.addEventListener('contextmenu', e => {
          e.preventDefault();
          const el = (s && s.elements ? s.elements : []).find(x => x.id === cell.elementId);
          const label = el ? `« ${el.text} »` : 'cette case';
          openClearCellConfirm(label, () => {
            const sNow = activeSubtheme();
            if (!sNow) return;
            const gNow = sNow.grids.find(x => x.id === g.id);
            if (!gNow) return;
            // Conserver la validation dans persistentCheckedIds avant de vider
            if (cell.checked && cell.elementId) {
              if (!sNow.persistentCheckedIds) sNow.persistentCheckedIds = [];
              if (!sNow.persistentCheckedIds.includes(cell.elementId)) sNow.persistentCheckedIds.push(cell.elementId);
            }
            gNow.grid[i] = { elementId: null, checked: false };
            _bingoSaveFolder(sNow.id);
            if (!_bingoRebuildGridCells([gNow.id])) renderGrid();
            renderElements();
          });
        });
      }

      // Grilles secondaires : pas de clic/contexte (cf ci-dessus), mais un aperçu détaché
      // apparaît dans l'espace libre à droite au survol — affiche le texte réel de la case sans
      // superposer quoi que ce soit sur la grille elle-même (cf #bingo-secondary-cell-preview).
      if (isSecondary) {
        div.addEventListener('mouseenter', () => _showSecondaryCellPreview(div, cellText, cell));
        div.addEventListener('mouseleave', _hideSecondaryCellPreview);
      }
    }

    gridEl.appendChild(div);
  });

  wrapper.appendChild(gridEl);

  return { wrapper, bingoLines };
}

// Aperçu détaché d'une case de grille secondaire au survol (cf isSecondary dans buildSingleGrid) :
// positionné dans l'espace libre à droite de la colonne secondaire (#grid-wrapper-secondary-col),
// jamais superposé à une grille. Une seule instance réutilisée dans le DOM (#bingo-secondary-
// cell-preview, cf index.html) plutôt que recréée à chaque survol.
function _showSecondaryCellPreview(cellDiv, cellText, cell) {
  const preview = document.getElementById('bingo-secondary-cell-preview');
  if (!preview) return;
  const secondaryCol = gridWrapper.querySelector('.grid-wrapper-secondary-col');
  if (!secondaryCol) return;

  preview.textContent = cellText;
  preview.classList.toggle('checked', !!cell.checked);
  preview.classList.toggle('bingo-line', cellDiv.classList.contains('bingo-line'));
  preview.classList.remove('hidden');

  // Positionné à droite de la colonne secondaire (la favorite est toujours à gauche), centré
  // verticalement sur la case survolée.
  const colRect = secondaryCol.getBoundingClientRect();
  const cellRect = cellDiv.getBoundingClientRect();
  preview.style.left = (colRect.right + 16) + 'px';
  preview.style.top = '0px'; // mesuré puis recentré ci-dessous une fois la hauteur réelle connue
  const previewHeight = preview.getBoundingClientRect().height;
  let top = cellRect.top + cellRect.height / 2 - previewHeight / 2;
  const viewportMargin = 8;
  top = Math.max(viewportMargin, Math.min(top, window.innerHeight - previewHeight - viewportMargin));
  preview.style.top = top + 'px';
}

function _hideSecondaryCellPreview() {
  const preview = document.getElementById('bingo-secondary-cell-preview');
  if (preview) preview.classList.add('hidden');
}

// skipSizeRecalc : true seulement quand l'appelant sait avec certitude que rien de
// dimensionnel n'a changé (ex : cocher une case) — évite le reflow synchrone coûteux
// de _adjustBingoGridSizes(). Par défaut false (comportement historique, toujours sûr) :
// ne jamais passer true pour un appelant qui pourrait tourner alors que la grille n'a
// pas encore été dimensionnée au moins une fois (page masquée, changement de dossier...).
// Tout ce que lit renderGrid() pour la page Bingo, SAUF les coches (toujours mises à jour par patch
// ciblé : _patchCellsAfterCheck au clic local, _bingoPatchRemoteChecks à distance). Deux empreintes
// égales ⇔ renderGrid() reproduirait exactement le même affichage. À appeler après getVisibleGrids()
// (qui nettoie _selectedGridIds), comme renderGrid() le fait.
function _bingoGridRenderKey() {
  const s = activeSubtheme();
  const prevNew = (s && _localShowNewBadge) ? _previousEpisodeActiveTextSet(s) : null;
  return JSON.stringify([
    _currentPage, _localActiveFolderId, activeTheme()?.id || null, s ? s.id : null,
    s ? [s.name, s.type || null, !!s.locked, !!s.archived, _isFolderBingo(s), _bingoLoadedFolders.has(s.id)] : null,
    s ? _bingoStructureKey(s) : null,
    s ? getFolderPath(state.folders, s.id).map(f => [f.id, f.name, !!f.locked, !!f.archived]) : null,
    _selectedGridIds, _bingoCreationOpen, _bingoCreationAutoCheckedId,
    s ? getMainGridId(s.id) : null, _localShowNewBadge,
    prevNew ? [...prevNew].sort() : null,
  ]);
}

function renderGrid(skipSizeRecalc = false) {
  _bingoLastGridRenderKey = null; // reposée en fin de rendu complet uniquement (pas sur les retours anticipés)
  const t = activeTheme();
  const s = activeSubtheme();
  const g = activeGrid();

  // Un dossier conteneur (jamais de grilles) n'a besoin d'aucun contrôle de gestion des
  // grilles/cases — seul Chemin reste affiché (Stats via le menu du dossier, cf .folder-mode en CSS).
  // Racine (aucun dossier affiché, !s) : même affichage qu'un dossier conteneur.
  document.getElementById('page-bingo')?.classList.toggle('folder-mode', !s || !_isFolderBingo(s));
  // Le panneau Création reste dans la page en mode dossier (pour mesurer la largeur des boutons, cf
  // _fitBingoLeftColButtons) : il doit donc y être fermé (ex. bingo supprimé → dossier conteneur affiché).
  if ((!s || !_isFolderBingo(s)) && _bingoCreationOpen) _setBingoCreationOpen(false, false);
  // Bleu (comme Création) seulement si les grilles affichées sont à générer ET générables — reposé plus bas.
  btnGenerate.classList.remove('btn-generate-needed');

  // Arrivée sur un bingo (chargement ou changement, y compris sans passer par switchFolder) : Création
  // ouvert s'il reste une grille affichée à générer, fermé sinon. Évalué une seule fois par arrivée,
  // une fois le contenu du bingo chargé (avant, ses grilles ne sont pas encore connues) — reset dans
  // switchFolder (retour sur le même bingo).
  // Aucune grille affichée (sélection pas encore remplie) : pas d'évaluation, elle se fera au rendu suivant.
  if (s && _isFolderBingo(s) && _bingoLoadedFolders.has(s.id) && _bingoCreationAutoCheckedId !== s.id
      && getVisibleGrids().length > 0) {
    _bingoCreationAutoCheckedId = s.id;
    _setBingoCreationOpen(_bingoVisibleGridsNeedGenerate(), false);
  }

  updateCreationButton();
  _updateNewBadgeButton();
  _hideSecondaryCellPreview();
  gridWrapper.innerHTML = '';
  gridWrapper.style.justifyContent = '';
  gridWrapper.style.alignItems = '';
  gridWrapper.style.paddingTop = '';
  gridWrapper.style.gap = '';

  // Boutons Dossiers / + Dossier / + Bingo centrés : dossier conteneur affiché, ou Racine (parentId null).
  const appendFolderModeButtons = parentId => {
    gridWrapper.style.justifyContent = 'center';
    gridWrapper.style.alignItems = 'center';
    gridWrapper.style.gap = 'var(--plus-gap)';
    const btnFolders = document.createElement('button');
    btnFolders.className = 'tl-empty-btn tl-empty-btn--folders';
    btnFolders.innerHTML = '<i data-lucide="folder"></i> Dossiers';
    btnFolders.addEventListener('click', () => openFoldersPage('bingo'));
    gridWrapper.appendChild(btnFolders);
    if (window.lucide) lucide.createIcons({ root: btnFolders });

    const btnFolder = document.createElement('button');
    btnFolder.className = 'btn-empty-state btn-empty-state-blue';
    btnFolder.textContent = '+ Dossier';
    btnFolder.addEventListener('click', () => openNewFolderModal(parentId));
    gridWrapper.appendChild(btnFolder);

    const btnBingo = document.createElement('button');
    btnBingo.className = 'btn-empty-state'; // vert par défaut (cf .btn-empty-state en CSS)
    btnBingo.textContent = '+ Bingo';
    btnBingo.addEventListener('click', () => {
      _homeNewGridAfterFolder = true;
      openNewThemeModal(parentId);
    });
    gridWrapper.appendChild(btnBingo);
  };

  if (!t) {
    bingoLayout.classList.remove('no-theme-layout');
    appendFolderModeButtons(null);
    sizeDisplay.textContent = '—';
    btnSizeMinus.disabled = true;
    btnSizePlus.disabled = true;
    btnGenerate.disabled = true;
    btnGenerate.classList.add('btn-disabled');
    return;
  }
  bingoLayout.classList.remove('no-theme-layout');

  if (!s) {
    gridWrapper.style.justifyContent = 'center';
    gridWrapper.style.alignItems = 'center';
    gridWrapper.style.paddingTop = '80px';
    const btn = document.createElement('button');
    btn.className = 'btn-empty-state btn-empty-state-blue';
    btn.textContent = '+ Nouveau dossier';
    btn.addEventListener('click', () => openNewFolderModal(_localActiveFolderId || null));
    gridWrapper.appendChild(btn);
    sizeDisplay.textContent = '—';
    btnSizeMinus.disabled = true;
    btnSizePlus.disabled = true;
    btnGenerate.disabled = true;
    btnGenerate.classList.add('btn-disabled');
    return;
  }

  const hasAnyGrid = s.grids.some(x => !x.archived);
  if (!hasAnyGrid || _selectedGridIds.length === 0) {
    gridWrapper.style.justifyContent = 'center';
    gridWrapper.style.alignItems = 'center';
    gridWrapper.style.paddingTop = '80px';
    gridWrapper.style.gap = 'var(--plus-gap)';
    // Le dossier actif a déjà son type figé (cf createFolder) : un dossier conteneur ne propose
    // jamais "+ Nouvelle grille" (il ne peut pas en contenir), un Bingo ne propose jamais
    // "+ Nouveau dossier" (il ne peut pas contenir de sous-dossier) — jamais les deux à la fois.
    if (_isFolderBingo(s)) {
      const btn = document.createElement('button');
      btn.className = 'btn-empty-state';
      btn.textContent = '+ Nouvelle grille';
      btn.addEventListener('click', openNewGridModal);
      gridWrapper.appendChild(btn);
    } else {
      // Dossier conteneur : boutons centrés à l'écran, sans cadre (cf .folder-mode en CSS) — pas de
      // décalage haut. Gros bouton Dossiers (comme la Tier List) avant + Dossier / + Bingo.
      gridWrapper.style.paddingTop = '';
      appendFolderModeButtons(_localActiveFolderId || null);
    }
    sizeDisplay.textContent = '—';
    btnSizeMinus.disabled = true;
    btnSizePlus.disabled = true;
    btnGenerate.disabled = true;
    btnGenerate.classList.add('btn-disabled');
    return;
  }

  const n = (g || s.grids.find(x => !x.archived)).gridSize;
  sizeDisplay.textContent = `${n}×${n}`;

  const locked = _bingoEditLocked();
  btnSizeMinus.disabled = locked || n <= MIN_SIZE;
  btnSizePlus.disabled = locked || n >= MAX_SIZE;

  const sArchivedIds = (s && s.archivedElementIds) ? s.archivedElementIds : [];
  const activeCount = (s.elements || []).filter(e => !sArchivedIds.includes(e.id)).length;
  const enoughElements = activeCount >= n * n;
  if (enoughElements) gridError.classList.add('hidden');

  const gridsToShow = getVisibleGrids();

  if (gridsToShow.length === 0) {
    gridWrapper.innerHTML = '<div class="no-grid-msg">Aucune grille sélectionnée — clique sur un onglet pour afficher une grille.</div>';
    gridWrapper.className = 'grid-wrapper';
    btnGenerate.disabled = true;
    btnGenerate.classList.add('btn-disabled');
    return;
  }

  const canGenerate = !locked && (enoughElements || canFillEmptyCellsVisibleGrids());
  btnGenerate.disabled = !canGenerate;
  btnGenerate.classList.toggle('btn-disabled', !canGenerate);
  // Grilles affichées toutes générées : Générer grisé, mais toujours cliquable (cf .btn-generate-done).
  btnGenerate.classList.toggle('btn-generate-done', !_bingoVisibleGridsNeedGenerate());
  btnGenerate.classList.toggle('btn-generate-needed', canGenerate && _bingoVisibleGridsNeedGenerate());

  const mainGridId = getMainGridId(s.id);
  const hasMainGrid = gridsToShow.length > 1 && !!mainGridId && gridsToShow.some(gx => gx.id === mainGridId);
  gridWrapper.className = `grid-wrapper grid-views-${gridsToShow.length}` + (hasMainGrid ? ' grid-wrapper-has-main' : '');

  const _pendingBingoEffects = [];

  // Grille principale : les grilles secondaires sont regroupées dans une colonne dédiée
  // à droite (cf .grid-wrapper-secondary-col en CSS) plutôt que placées directement dans
  // gridWrapper, sinon elles se retrouveraient dans le même flex-row que la grille principale.
  // secondaryCol n'est inséré dans gridWrapper qu'APRÈS la grille principale (cf fin de la
  // boucle ci-dessous) pour que l'ordre DOM place bien la principale à gauche.
  let secondaryCol = null;
  if (hasMainGrid) {
    secondaryCol = document.createElement('div');
    secondaryCol.className = 'grid-wrapper-secondary-col';
  }

  gridsToShow.forEach(gridItem => {
    const isActive = gridItem.id === (g?.id);
    const isSecondary = hasMainGrid && gridItem.id !== mainGridId;
    const { wrapper, bingoLines } = buildSingleGrid(t, gridItem, isActive, gridsToShow.length, isSecondary);

    // Drag & drop des grilles affichées (réordonnancement) retiré à la demande de l'utilisateur.

    if (secondaryCol && !wrapper.classList.contains('grid-view-wrapper-main')) {
      secondaryCol.appendChild(wrapper);
    } else {
      gridWrapper.appendChild(wrapper);
    }
    _pendingBingoEffects.push({ gridId: gridItem.id, lineCount: bingoLines.length });
  });

  // Inséré après la grille principale (déjà dans gridWrapper à ce stade) quel que soit l'ordre
  // de gridsToShow, pour garantir "principale à gauche, secondaires à droite" dans tous les cas.
  if (secondaryCol) gridWrapper.appendChild(secondaryCol);

  // Icônes des grilles seulement (les boutons autour gèrent les leurs) ; sauté quand skipSizeRecalc
  // est vrai (aucune icône ne peut avoir changé dans ce cas — cf commentaire sur skipSizeRecalc plus bas).
  if (!skipSizeRecalc && window.lucide) lucide.createIcons({ root: gridWrapper });
  // _adjustBingoGridSizes() force un reflow synchrone (getBoundingClientRect/getComputedStyle) :
  // coûteux sur machine lente, à sauter uniquement quand l'appelant garantit qu'aucune dimension
  // n'a changé (voir skipSizeRecalc en tête de fonction).
  if (!skipSizeRecalc) {
    _adjustBingoGridSizes();
    // Re-mesurer après le premier paint réel : au chargement initial (ou juste après le
    // changement de page), le navigateur peut ne pas avoir fini la mise en page au moment de
    // l'appel synchrone ci-dessus (polices pas encore chargées, extensions qui retardent le
    // rendu...) — la mesure donne alors une grille minuscule tant qu'aucune interaction ne
    // redéclenche renderGrid(). requestAnimationFrame garantit un recalcul après paint.
    requestAnimationFrame(_adjustBingoGridSizes);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(_adjustBingoGridSizes);
  } else {
    // Cases reconstruites mais dimensions inchangées : seul le texte est à réajuster.
    _fitBingoCellTexts();
  }

  // Déclencher après que les wrappers sont dans le DOM et que le layout est calculé
  setTimeout(() => {
    _pendingBingoEffects.forEach(({ gridId, lineCount }) => {
      triggerBingoEffectIfNew(gridId, lineCount);
    });
  }, 0);
  _bingoLastGridRenderKey = _bingoGridRenderKey();
}

// Reconstruit SEULEMENT les cases des grilles données (ids), dans leur cadre déjà affiché, au lieu
// d'un renderGrid() complet (toutes les grilles + 3 recalculs de taille). Vider/générer des cases ne
// change jamais la taille d'une grille : cadre, titre et dimensions (styles posés par
// _adjustBingoGridSizes) sont gardés, seules les cases sont remplacées (construites par
// buildSingleGrid, comme dans renderGrid, donc avec des handlers frais). Grille non affichée : rien
// à faire. Retourne false si l'affichage ne correspond pas à l'état attendu → l'appelant fait renderGrid().
function _bingoRebuildGridCells(gridIds) {
  const t = activeTheme();
  const s = activeSubtheme();
  if (!t || !s || _currentPage !== 'bingo') return false;
  const gridsToShow = getVisibleGrids();
  const g = activeGrid();
  const mainGridId = getMainGridId(s.id);
  const hasMainGrid = gridsToShow.length > 1 && !!mainGridId && gridsToShow.some(gx => gx.id === mainGridId);
  const jobs = [];
  for (const id of new Set(gridIds)) {
    const gx = gridsToShow.find(x => x.id === id);
    if (!gx) continue;
    const wrapperEl = gridWrapper.querySelector(`.grid-view-wrapper[data-grid-id="${id}"]`);
    const gridEl = wrapperEl && wrapperEl.querySelector('.bingo-grid');
    const isSecondary = hasMainGrid && gx.id !== mainGridId;
    if (!gridEl || gridEl.children.length !== gx.gridSize * gx.gridSize) return false;
    if (!!wrapperEl.closest('.grid-wrapper-secondary-col') !== isSecondary) return false;
    jobs.push({ gx, wrapperEl, gridEl, isSecondary });
  }
  jobs.forEach(({ gx, gridEl, isSecondary }) => {
    const { wrapper } = buildSingleGrid(t, gx, gx.id === g?.id, gridsToShow.length, isSecondary);
    gridEl.replaceChildren(...wrapper.querySelector('.bingo-grid').childNodes);
  });
  // Contour "dernière case validée" : peut passer d'une grille à l'autre (ex. vider la case cochée).
  _patchCellsAfterCheck(null);
  jobs.forEach(({ wrapperEl }) => _fitBingoCellTexts(wrapperEl));
  gridsToShow.forEach(gx => {
    triggerBingoEffectIfNew(gx.id, getBingoResult(gx.gridSize, gx.grid.slice(0, gx.gridSize * gx.gridSize)).lines.length);
  });
  _bingoRefreshGenerateState();
  // L'affichage correspond désormais à l'état courant (cases reconstruites depuis lui) : l'empreinte
  // du dernier rendu complet est mise à jour, sauf si elle était déjà inconnue.
  if (_bingoLastGridRenderKey !== null) _bingoLastGridRenderKey = _bingoGridRenderKey();
  return true;
}

// État des boutons Générer/Création après une modification de cases sans renderGrid() — mêmes
// calculs que la fin de renderGrid() (cases vides → Générer "à faire", Création bloqué…).
function _bingoRefreshGenerateState() {
  const s = activeSubtheme();
  if (!s) return;
  const first = activeGrid() || (s.grids || []).find(x => !x.archived);
  if (!first) return;
  const n = first.gridSize;
  const locked = _bingoEditLocked();
  const archivedIds = s.archivedElementIds || [];
  const enoughElements = (s.elements || []).filter(e => !archivedIds.includes(e.id)).length >= n * n;
  if (enoughElements) gridError.classList.add('hidden');
  const canGenerate = !locked && (enoughElements || canFillEmptyCellsVisibleGrids());
  btnGenerate.disabled = !canGenerate;
  btnGenerate.classList.toggle('btn-disabled', !canGenerate);
  btnGenerate.classList.toggle('btn-generate-done', !_bingoVisibleGridsNeedGenerate());
  btnGenerate.classList.toggle('btn-generate-needed', canGenerate && _bingoVisibleGridsNeedGenerate());
  updateCreationButton();
}

// Dimensionne chaque .bingo-grid pour occuper au maximum l'espace disponible
// (largeur ET hauteur) sans jamais déborder — mesuré dynamiquement plutôt que
// deviné en vh, car la hauteur du header au-dessus varie (titre, boutons wrap).
// La grille est carrée (aspect-ratio:1/1) ET chaque cellule l'est aussi (.bingo-cell
// aspect-ratio:1) : contraindre uniquement max-height ne suffit pas, car les cellules
// restent dimensionnées par la LARGEUR des colonnes (1fr) — si celle-ci reste grande
// pendant que la hauteur est bridée, les cellules deviennent plus hautes que l'espace
// alloué et se chevauchent. Il faut donc calculer le côté du carré (min de la largeur
// et de la hauteur réellement disponibles) et fixer explicitement width ET height.
// Colonne de gauche Bingo : tous ses boutons (cadre du haut, Création, panneau Création, même fermé)
// prennent la largeur naturelle du plus long (--bingo-btn-w, cf CSS) — le cadre du haut garde ainsi
// toujours la même taille. Les boutons masqués (display:none) mesurent 0 et sont ignorés. Rien à faire
// page Bingo masquée (tout mesurerait 0) : refait au prochain rendu.
function _fitBingoLeftColButtons() {
  const col = document.getElementById('bingo-left-col');
  if (!col || !col.offsetParent) return;
  const els = col.querySelectorAll('.bingo-tools-frame > .btn-action, #btn-bingo-creation, #bingo-creation-group > .btn-action, #bingo-creation-group .lock-group > .btn-action, #global-size-control');
  els.forEach(el => { el.style.width = 'max-content'; });
  let w = 0;
  els.forEach(el => { w = Math.max(w, el.getBoundingClientRect().width); });
  els.forEach(el => { el.style.width = ''; });
  if (w > 0) col.style.setProperty('--bingo-btn-w', Math.ceil(w) + 'px');
}

function _adjustBingoGridSizes() {
  _fitBingoLeftColButtons();
  document.querySelectorAll('.cases-sidebar.open').forEach(_adjustSidebarMaxHeight);
  // Le cadre des grilles (.panel-grid) reprend toute la largeur laissée par les panneaux le temps de
  // la mesure, puis est resserré autour des grilles une fois dimensionnées (cf .bingo-layout-fit) —
  // sinon la largeur disponible mesurée serait celle du cadre déjà resserré (spirale de rétrécissement).
  const panelGrid = gridWrapper.closest('.panel-grid');
  bingoLayout.classList.remove('bingo-layout-fit');
  const wrappers = gridWrapper.querySelectorAll('.grid-view-wrapper');
  if (!wrappers.length) return;
  // Réinitialiser AVANT de mesurer : .grid-view-wrapper est en flex:1 1 0 (min-width:0), donc
  // sans ça un width fixé par l'appel précédent influence la largeur mesurée du wrapper au tour
  // suivant (le wrapper se contracte au contenu) — spirale de rétrécissement à chaque nouveau
  // render/resize. On mesure toujours la largeur "naturelle" que le flex donnerait sans contrainte.
  wrappers.forEach(wrapper => {
    const gridEl = wrapper.querySelector('.bingo-grid');
    if (gridEl) { gridEl.style.width = ''; gridEl.style.maxHeight = ''; }
    wrapper.style.width = '';
  });
  // Même raison : les cadres repassent en flex (largeur "naturelle") le temps de la mesure, puis
  // sont resserrés autour de leur grille à la fin (cf .grid-wrapper-fit, sans grille favorite).
  gridWrapper.classList.remove('grid-wrapper-fit');

  // Basé sur le viewport (pas le parent, qui s'étire librement avec son contenu)
  // pour garantir qu'il ne faut jamais scroller pour voir le bas de la grille.
  // Il faut soustraire tout ce qui reste SOUS gridWrapper jusqu'au bas de page :
  // le padding-bottom de .panel-grid (hérité de .panel) et celui de .main, sinon
  // le total dépasse legèrement 100vh malgré ce calcul (débordement observé : ~19px).
  const panelGridStyle = getComputedStyle(panelGrid);
  const mainStyle = getComputedStyle(document.querySelector('.main'));
  const bottomReserve = parseFloat(panelGridStyle.paddingBottom) + parseFloat(panelGridStyle.borderBottomWidth) + parseFloat(mainStyle.paddingBottom);
  const totalAvailableHeight = window.innerHeight - gridWrapper.getBoundingClientRect().top - bottomReserve;

  const secondaryCol = gridWrapper.querySelector('.grid-wrapper-secondary-col');
  if (secondaryCol) {
    // Mode "grille principale" : la grille principale occupe toute la hauteur disponible (une
    // seule "rangée"), les grilles secondaires sont empilées dans leur propre colonne — leurs
    // `top` DOM n'ont donc aucun rapport avec des rangées de la grille principale, contrairement
    // au calcul rowTops ci-dessous qui suppose un flex-wrap classique à plat.
    const secWrappers = secondaryCol.querySelectorAll('.grid-view-wrapper');
    const secGapV = parseFloat(getComputedStyle(secondaryCol).rowGap || getComputedStyle(secondaryCol).gap) || 0;
    // Toujours au moins 2 "parts" de hauteur : avec une seule grille secondaire, elle garde la taille
    // réduite qu'elle aurait à 2 (au lieu d'occuper toute la hauteur comme la favorite).
    const secSlots = Math.max(2, secWrappers.length);
    const secAvailableHeight = (totalAvailableHeight - secGapV * (secSlots - 1)) / secSlots;

    // secondaryCol n'a plus de largeur CSS fixe (cf .grid-wrapper-secondary-col) : on lui donne ici
    // la largeur exacte que ferait une grille secondaire carrée occupant toute sa hauteur allouée
    // (secAvailableHeight), pour que les grilles secondaires ENSEMBLE remplissent toute la hauteur
    // disponible au lieu de rester petites et plafonnées par une largeur de colonne arbitraire.
    secondaryCol.style.width = '';
    if (secWrappers.length > 0) {
      const sampleWrapper = secWrappers[0];
      const sampleStyle = getComputedStyle(sampleWrapper);
      const samplePaddingV = parseFloat(sampleStyle.paddingTop) + parseFloat(sampleStyle.paddingBottom)
        + parseFloat(sampleStyle.borderTopWidth) + parseFloat(sampleStyle.borderBottomWidth);
      const samplePaddingH = parseFloat(sampleStyle.paddingLeft) + parseFloat(sampleStyle.paddingRight);
      const titleRowEl = sampleWrapper.querySelector('.grid-view-title-row');
      const headerHeight = titleRowEl ? titleRowEl.getBoundingClientRect().height : 0;
      const sampleGap = parseFloat(sampleStyle.rowGap || sampleStyle.gap) || 0;
      const cellSide = Math.max(80, secAvailableHeight - headerHeight - samplePaddingV - sampleGap - 4);
      const colWidth = cellSide + samplePaddingH;
      // Bornes : jamais plus large que ~40% du conteneur (garder une grille principale substantielle
      // même avec une seule grille secondaire très haute), jamais plus étroit que l'ancien plancher.
      const gwWidthNow = gridWrapper.getBoundingClientRect().width;
      secondaryCol.style.width = Math.max(180, Math.min(colWidth, gwWidthNow * 0.4)) + 'px';
    }

    const mainWrapper = gridWrapper.querySelector('.grid-view-wrapper-main');
    if (mainWrapper) {
      // mainWrapper est en width:fit-content (cf CSS .grid-view-wrapper-main) pour épouser le
      // carré de la grille sans laisser de vide sur les côtés — sa propre largeur mesurée n'est
      // donc PAS la largeur disponible (elle dépend justement de ce qu'on est en train de calculer).
      // On utilise plutôt l'espace du conteneur gridWrapper moins la colonne secondaire et le gap.
      const gwStyle = getComputedStyle(gridWrapper);
      const gwGapH = parseFloat(gwStyle.columnGap || gwStyle.gap) || 0;
      const availableWidth = gridWrapper.getBoundingClientRect().width - secondaryCol.getBoundingClientRect().width - gwGapH;
      _sizeSingleGridWrapper(mainWrapper, totalAvailableHeight, availableWidth);
    }

    secWrappers.forEach(wrapper => _sizeSingleGridWrapper(wrapper, secAvailableHeight));
    bingoLayout.classList.add('bingo-layout-fit');
    _fitBingoCellTexts();
    return;
  }

  // Avec flex-wrap, un grand nombre de grilles peut occuper plusieurs rangées : diviser la
  // hauteur disponible par le nombre de rangées réellement affichées (détecté par les tops
  // distincts des wrappers), sinon chaque grille tente de prendre toute la hauteur du viewport
  // et déborde dès qu'il y a plus d'une rangée.
  const rowTops = new Set(Array.from(wrappers).map(w => Math.round(w.getBoundingClientRect().top)));
  const rowCount = Math.max(1, rowTops.size);
  const wrapperGapV = parseFloat(getComputedStyle(gridWrapper).rowGap || getComputedStyle(gridWrapper).gap) || 0;
  const availableHeight = (totalAvailableHeight - wrapperGapV * (rowCount - 1)) / rowCount;
  // Largeur de cadre fixée d'après la grille (et non width:fit-content) : un titre long élargirait
  // sinon chaque cadre au-delà de sa part de la rangée, et 3 grilles passeraient à la ligne.
  // Appliquée après toutes les mesures (sans effet tant que flex-basis:0).
  const fitWidths = Array.from(wrappers).map(wrapper => _sizeSingleGridWrapper(wrapper, availableHeight));
  wrappers.forEach((wrapper, i) => { if (fitWidths[i]) wrapper.style.width = fitWidths[i] + 'px'; });
  gridWrapper.classList.add('grid-wrapper-fit');
  bingoLayout.classList.add('bingo-layout-fit');
  _fitBingoCellTexts();
}

function _sizeSingleGridWrapper(wrapper, availableHeight, availableWidth = null) {
  const gridEl = wrapper.querySelector('.bingo-grid');
  if (!gridEl) return;
  const headerHeight = Array.from(wrapper.children).reduce((sum, child) => {
    return child === gridEl ? sum : sum + child.getBoundingClientRect().height;
  }, 0);
  const wrapperStyle = getComputedStyle(wrapper);
  const wrapperPaddingV = parseFloat(wrapperStyle.paddingTop) + parseFloat(wrapperStyle.paddingBottom)
    + parseFloat(wrapperStyle.borderTopWidth) + parseFloat(wrapperStyle.borderBottomWidth);
  const wrapperPaddingH = parseFloat(wrapperStyle.paddingLeft) + parseFloat(wrapperStyle.paddingRight);
  const wrapperGap = parseFloat(wrapperStyle.rowGap || wrapperStyle.gap) || 0;
  const gapCount = wrapper.children.length - 1;
  const maxH = Math.max(80, availableHeight - headerHeight - wrapperPaddingV - wrapperGap * gapCount - 4);
  const wrapperBorderH = parseFloat(wrapperStyle.borderLeftWidth) + parseFloat(wrapperStyle.borderRightWidth);
  const rawWidth = availableWidth !== null ? availableWidth : wrapper.getBoundingClientRect().width;
  // rawWidth inclut la bordure du cadre : la retirer aussi, sinon le cadre resserré (cf
  // .grid-wrapper-fit) dépasse sa part de la rangée de 2px et la 3e grille passe à la ligne.
  // Arrondi à l'inférieur pour la même raison (sous-pixels cumulés sur 3 grilles).
  const maxW = Math.max(80, rawWidth - wrapperPaddingH - wrapperBorderH);
  const side = Math.floor(Math.min(maxH, maxW));
  gridEl.style.maxHeight = side + 'px';
  gridEl.style.width = side + 'px';
  // Largeur extérieure du cadre qui épouse exactement la grille (box-sizing: border-box)
  return side + wrapperPaddingH + wrapperBorderH;
}

// Une seule mesure par image affichée pendant un redimensionnement de fenêtre (l'événement 'resize'
// arrive bien plus souvent, et _adjustBingoGridSizes() est coûteux).
let _bingoResizeRaf = 0;
window.addEventListener('resize', () => {
  if (_bingoResizeRaf) return;
  _bingoResizeRaf = requestAnimationFrame(() => {
    _bingoResizeRaf = 0;
    if (document.getElementById('page-bingo').classList.contains('active')) _adjustBingoGridSizes();
  });
});

// ──────────────────────────────────────────────
// Détection des bingos
// ──────────────────────────────────────────────
function getBingoResult(n, grid) {
  const indices = new Set();
  const lines = [];

  const isChecked = (r, c) => {
    const cell = grid[r * n + c];
    return cell && cell.elementId && cell.checked;
  };

  for (let r = 0; r < n; r++) {
    if (Array.from({ length: n }, (_, c) => isChecked(r, c)).every(Boolean)) {
      for (let c = 0; c < n; c++) indices.add(r * n + c);
      lines.push(`Ligne ${r + 1}`);
    }
  }

  for (let c = 0; c < n; c++) {
    if (Array.from({ length: n }, (_, r) => isChecked(r, c)).every(Boolean)) {
      for (let r = 0; r < n; r++) indices.add(r * n + c);
      lines.push(`Colonne ${c + 1}`);
    }
  }

  if (Array.from({ length: n }, (_, i) => isChecked(i, i)).every(Boolean)) {
    for (let i = 0; i < n; i++) indices.add(i * n + i);
    lines.push('Diagonale ↘');
  }

  if (Array.from({ length: n }, (_, i) => isChecked(i, n - 1 - i)).every(Boolean)) {
    for (let i = 0; i < n; i++) indices.add(i * n + (n - 1 - i));
    lines.push('Diagonale ↙');
  }

  return { indices, lines };
}

// ──────────────────────────────────────────────
// Modale : nouveau dossier (remplace modal-new-theme)
// ──────────────────────────────────────────────
const modalNewTheme        = document.getElementById('modal-new-folder');
const newThemeNameInput    = document.getElementById('new-folder-name-input');
const btnConfirmNewTheme   = document.getElementById('btn-confirm-new-folder');

let _editFolderId = null; // null = mode création, sinon id du dossier en cours d'édition ou de duplication
let _folderModalMode = 'create'; // 'create' | 'edit' | 'duplicate'
// "Nouveau Bingo" depuis l'accueil : fait apparaître la section grille dans le modal "Nouveau
// dossier" (fusion des deux modals) — voir openNewThemeModal / confirmNewTheme.
let _homeNewGridAfterFolder = false;
// Création lancée depuis la page Dossiers : on y reste (pas de bascule vers Bingo, dossier actif inchangé).
// Fixé à chaque ouverture par openNewThemeModal, jamais hérité d'une ouverture précédente.
let _folderModalStayOnFoldersPage = false;

// Lit l'état des 2 checkboxes exclusives Saison/Épisode : retourne 'season' | 'episode' | null
function _readNumberingType(seasonCb, episodeCb) {
  if (seasonCb && seasonCb.checked) return 'season';
  if (episodeCb && episodeCb.checked) return 'episode';
  return null;
}

// N'affiche que la case pertinente au type de dossier édité : "Saison" seulement pour un Dossier
// conteneur, "Épisode" seulement pour un Bingo — les deux notions n'ont de sens que dans leur
// contexte respectif (une "saison" contient des épisodes, jamais l'inverse).
function _applyNumberingChecksVisibility(isBingo, seasonCb, episodeCb) {
  const seasonLabel = seasonCb ? seasonCb.closest('.modal-numbering-check') : null;
  const episodeLabel = episodeCb ? episodeCb.closest('.modal-numbering-check') : null;
  if (seasonLabel) seasonLabel.classList.toggle('hidden', isBingo);
  if (episodeLabel) episodeLabel.classList.toggle('hidden', !isBingo);
}

// Rend les 2 checkboxes mutuellement exclusives (cocher l'une décoche l'autre) et met à jour
// l'affichage du champ numéro + la prévisualisation du préfixe (S01/Ep01) sur le champ nom.
// labelInput (optionnel) : champ du texte affiché avant le numéro. En passant de Saison à Épisode
// (modal Tier List, où les deux cases sont visibles), un texte encore par défaut ("S"/"Ep") suit le
// type coché ; un texte personnalisé n'est jamais écrasé.
function _wireNumberingChecks(seasonCb, episodeCb, wrap, numberInput, nameInput, prefixEl, labelInput = null) {
  const update = () => {
    const type = _readNumberingType(seasonCb, episodeCb);
    if (type && labelInput && ['S', 'Ep'].includes(labelInput.value)) labelInput.value = _defaultNumberingLabel(type);
    if (wrap) wrap.classList.toggle('hidden', !type);
    if (type && numberInput) numberInput.focus();
    _updateNamePrefixPreview(seasonCb, episodeCb, numberInput, nameInput, prefixEl, labelInput);
  };
  if (seasonCb) seasonCb.addEventListener('change', () => { if (seasonCb.checked && episodeCb) episodeCb.checked = false; update(); });
  if (episodeCb) episodeCb.addEventListener('change', () => { if (episodeCb.checked && seasonCb) seasonCb.checked = false; update(); });
  if (numberInput) numberInput.addEventListener('input', () => _updateNamePrefixPreview(seasonCb, episodeCb, numberInput, nameInput, prefixEl, labelInput));
  if (labelInput) labelInput.addEventListener('input', () => _updateNamePrefixPreview(seasonCb, episodeCb, numberInput, nameInput, prefixEl, labelInput));
}

// Affiche en grisé, superposé au champ nom, le préfixe S01/Ep01 qui sera ajouté au nom final —
// et décale le padding du texte tapé pour qu'il ne chevauche pas le préfixe affiché. Le placeholder
// n'annonce "(optionnel)" que quand une numérotation est cochée (le nom devient alors un sous-titre
// facultatif) ; sans numérotation, le nom reste obligatoire et le placeholder ne doit pas le suggérer.
function _updateNamePrefixPreview(seasonCb, episodeCb, numberInput, nameInput, prefixEl, labelInput = null) {
  if (!nameInput) return;
  const type = _readNumberingType(seasonCb, episodeCb);
  nameInput.placeholder = type ? 'Nom (optionnel)...' : 'Nom...';
  if (!prefixEl) return;
  const num = numberInput ? parseInt(numberInput.value, 10) : NaN;
  if (!type || !num || num < 1) {
    prefixEl.textContent = '';
    nameInput.style.paddingLeft = '';
    return;
  }
  const label = labelInput ? labelInput.value : _defaultNumberingLabel(type);
  const prefix = label + String(num).padStart(2, '0') + ' ';
  prefixEl.textContent = prefix;
  requestAnimationFrame(() => {
    const w = prefixEl.getBoundingClientRect().width;
    nameInput.style.paddingLeft = (13 + w) + 'px';
  });
}

// ── Dropdown "Emplacement" arborescent (remplace visuellement un <select> de dossiers) ────────
// Le <select> caché passé en paramètre reste la source de vérité (comme pour .tl-preset-dropdown) :
// on ne fait que synchroniser un bouton + panneau flottant par-dessus, avec le même mécanisme de
// rétractation par dossier (chevron, sessionStorage) que renderFoldersPanelTree.
let _folderTreeDropdownPanel = null;
let _folderTreeDropdownCloseHandler = null;
function _closeFolderTreeDropdown() {
  if (_folderTreeDropdownPanel) { _folderTreeDropdownPanel.remove(); _folderTreeDropdownPanel = null; }
  if (_folderTreeDropdownCloseHandler) { document.removeEventListener('click', _folderTreeDropdownCloseHandler); _folderTreeDropdownCloseHandler = null; }
  document.querySelectorAll('.folder-tree-dropdown-btn.open').forEach(b => b.classList.remove('open'));
}

// rootFolders : tableau de dossiers racine (chacun avec sa propriété `.folders` pour les enfants)
// rootLabel : texte affiché pour l'option racine (aucun parent)
// showFullPath : le bouton affiche le chemin complet ("Saison \ Sous-dossier") au lieu du seul nom.
function _setupFolderTreeDropdown(selectEl, btnEl, rootFolders, rootLabel, storageKey, excludeFn = null, showFullPath = false) {
  const labelSpan = btnEl.querySelector('span');

  function findFolderLabel(folders, id) {
    for (const f of (folders || [])) {
      if (f.id === id) return f.name;
      const found = findFolderLabel(f.folders, id);
      if (found) return showFullPath ? f.name + ' \\ ' + found : found;
    }
    return null;
  }

  function refreshBtn() {
    const val = selectEl.value;
    const name = val ? findFolderLabel(rootFolders, val) : null;
    labelSpan.textContent = name || rootLabel;
    // Relu à chaque fois : lucide remplace l'icône par un nouvel élément à chaque createIcons.
    const iconEl = btnEl.querySelector('[data-lucide]');
    if (iconEl) iconEl.setAttribute('data-lucide', name ? 'folder-closed' : 'house');
    if (window.lucide) lucide.createIcons({ root: btnEl });
  }

  function selectFolder(id) {
    selectEl.value = id || '';
    refreshBtn();
    _closeFolderTreeDropdown();
    selectEl.dispatchEvent(new Event('change'));
  }

  // Navigation comme le cadre Dossiers (2026-11-30) : fil d'Ariane "Racine \ …" en haut, seuls les
  // sous-dossiers du dossier ouvert (navId) sont listés ; clic = l'ouvrir ; "Choisir ce dossier" (en
  // bas) valide le dossier ouvert. Les dossiers exclus (excludeFn : bingos, dossier déplacé…) ne sont
  // jamais listés ni ouvrables ; les archivés restent proposés (choix utilisateur).
  let navId = null;
  const isExcluded = f => !!(excludeFn && excludeFn(f));
  function renderPanel(panel) {
    panel.innerHTML = '';
    const navFolder = navId ? findFolderById(rootFolders, navId) : null;
    if (!navFolder || isExcluded(navFolder)) navId = null;
    const nav = navId ? navFolder : null;

    panel.appendChild(_menuBreadcrumbEl(nav ? getFolderPath(rootFolders, nav.id) : [], id => { navId = id; renderPanel(panel); }));

    const list = ((nav ? nav.folders : rootFolders) || []).filter(f => !isExcluded(f));
    list.forEach(f => {
      const row = document.createElement('div');
      row.className = 'fp-folder-row';
      const icon = document.createElement('span');
      icon.className = 'fp-folder-icon';
      icon.innerHTML = '<i data-lucide="folder-closed"></i>';
      const name = document.createElement('span');
      name.className = 'fp-folder-name';
      name.textContent = f.name;
      row.appendChild(icon);
      row.appendChild(name);
      row.addEventListener('click', e => { e.stopPropagation(); navId = f.id; renderPanel(panel); });
      panel.appendChild(row);
    });
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fp-empty folder-tree-dropdown-empty';
      empty.textContent = 'Aucun sous-dossier';
      panel.appendChild(empty);
    }

    const choose = document.createElement('button');
    choose.type = 'button';
    choose.className = 'folder-tree-dropdown-choose';
    choose.textContent = 'Choisir ce dossier';
    choose.addEventListener('click', e => { e.stopPropagation(); selectFolder(navId); });
    panel.appendChild(choose);

    if (window.lucide) lucide.createIcons({ root: panel });
  }

  btnEl.onclick = e => {
    e.stopPropagation();
    if (_folderTreeDropdownPanel) { _closeFolderTreeDropdown(); return; }
    const panel = document.createElement('div');
    panel.className = 'folder-tree-dropdown-panel';
    // Clics dans le panneau (fil d'Ariane, zones vides) : ne ferment jamais le menu.
    panel.addEventListener('click', ev => ev.stopPropagation());

    // À l'ouverture : le dossier déjà choisi (Racine si aucun).
    navId = selectEl.value || null;
    renderPanel(panel);

    document.body.appendChild(panel);
    const rect = btnEl.getBoundingClientRect();
    panel.style.left = rect.left + 'px';
    panel.style.top = (rect.bottom + 4) + 'px';
    panel.style.width = rect.width + 'px';
    requestAnimationFrame(() => {
      const pr = panel.getBoundingClientRect();
      if (pr.bottom > window.innerHeight - 8) panel.style.top = (rect.top - pr.height - 4) + 'px';
    });
    btnEl.classList.add('open');
    _folderTreeDropdownPanel = panel;
    if (window.lucide) lucide.createIcons({ root: panel });
    _folderTreeDropdownCloseHandler = () => _closeFolderTreeDropdown();
    setTimeout(() => document.addEventListener('click', _folderTreeDropdownCloseHandler), 0);
  };

  refreshBtn();
}

function openNewThemeModal(parentId = null, stayOnFoldersPage = false) {
  if (!modalNewTheme) return;
  _editFolderId = null;
  _folderModalMode = 'create';
  _folderModalStayOnFoldersPage = stayOnFoldersPage;

  const parentWrap = document.getElementById('new-folder-parent-wrap');
  if (parentWrap) parentWrap.style.display = '';
  const modalTitle = document.getElementById('new-folder-modal-title');
  if (modalTitle) modalTitle.textContent = _homeNewGridAfterFolder ? 'NOUVEAU BINGO' : 'Nouveau dossier';
  if (btnConfirmNewTheme) btnConfirmNewTheme.textContent = 'Créer';

  // Peupler le select parent
  const sel = document.getElementById('new-folder-parent-select');
  if (sel) {
    sel.innerHTML = '';
    const rootOpt = document.createElement('option');
    rootOpt.value = '';
    rootOpt.textContent = '— Racine —';
    sel.appendChild(rootOpt);
    function _addOptions(folders, depth) {
      (folders || []).forEach(f => {
        // Un dossier-bingo ne peut jamais recevoir de sous-dossier/bingo (feuille de l'arbre) :
        // exclu comme parent possible, et pas de récursion dans ses enfants (il n'en a jamais).
        if (_isFolderBingo(f)) return;
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = '  '.repeat(depth) + f.name;
        sel.appendChild(opt);
        _addOptions(f.folders, depth + 1);
      });
    }
    _addOptions(state.folders, 0);
    sel.value = parentId || '';
    const dropdownBtn = document.getElementById('new-folder-parent-dropdown-btn');
    if (dropdownBtn) _setupFolderTreeDropdown(sel, dropdownBtn, state.folders || [], '— Racine —', 'fp_newfolder_collapsed', _isFolderBingo, true);
  }

  newThemeNameInput.value = '';
  const seasonCb = document.getElementById('new-folder-numbering-season');
  const episodeCb = document.getElementById('new-folder-numbering-episode');
  const numberingWrap = document.getElementById('new-folder-numbering-wrap');
  const numberingNumber = document.getElementById('new-folder-numbering-number');
  _applyNumberingChecksVisibility(_homeNewGridAfterFolder, seasonCb, episodeCb);
  if (seasonCb) seasonCb.checked = false;
  if (episodeCb) episodeCb.checked = false;
  if (numberingWrap) numberingWrap.classList.add('hidden');
  if (numberingNumber) numberingNumber.value = '';
  const numberingLabel = document.getElementById('new-folder-numbering-label');
  if (numberingLabel) numberingLabel.value = _defaultNumberingLabel(_homeNewGridAfterFolder ? 'episode' : 'season');
  _updateNamePrefixPreview(seasonCb, episodeCb, numberingNumber, newThemeNameInput, document.getElementById('new-folder-name-prefix'), numberingLabel);

  // Section grille (fusion avec le modal "Nouvelle grille") : visible uniquement pour
  // "Nouveau Bingo" (_homeNewGridAfterFolder) — pas pour "Nouveau dossier" simple.
  const gridWrap = document.getElementById('new-folder-grid-wrap');
  if (gridWrap) {
    gridWrap.classList.toggle('hidden', !_homeNewGridAfterFolder);
    if (_homeNewGridAfterFolder) {
      const gridNameInput = document.getElementById('new-folder-grid-name-input');
      if (gridNameInput) gridNameInput.value = '';
      gridWrap.querySelectorAll('.grid-name-preset-check input').forEach(cb => { cb.checked = false; });
    }
  }

  modalNewTheme.classList.remove('hidden');
  setTimeout(() => { newThemeNameInput.focus(); newThemeNameInput.select(); }, 50);
}

// Point d'entrée "Nouveau dossier" simple : force toujours le mode dossier, indépendamment de tout
// état résiduel laissé par un précédent "+ Bingo" annulé (cf closeNewThemeModal). Le seul appelant
// légitime de _homeNewGridAfterFolder=true (bouton "+ Bingo") ouvre le modal directement via
// openNewThemeModal, sans passer par ce wrapper, pour ne jamais se faire écraser son propre flag.
function openNewFolderModal(parentId = null, stayOnFoldersPage = false) {
  _homeNewGridAfterFolder = false;
  openNewThemeModal(parentId, stayOnFoldersPage);
}

// Texte avant le numéro à préremplir pour un dossier existant : le sien s'il en a un, sinon "S"/"Ep"
// selon le seul type de numérotation proposé pour ce dossier (cf _applyNumberingChecksVisibility).
function _folderNumberingLabel(folder) {
  if (folder.numbering) return typeof folder.numbering.label === 'string' ? folder.numbering.label : _defaultNumberingLabel(folder.numbering.type);
  return _defaultNumberingLabel(_isFolderBingo(folder) ? 'episode' : 'season');
}

// "Renommer" un dossier existant : réutilise la modal de création, pré-remplie (nom + numérotation),
// sans changer de parent. Le champ nom ne contient jamais le préfixe S01/Ep01 — seulement le sous-titre
// saisi par l'utilisateur (vide si le dossier numéroté n'en a pas).
function openEditFolderModal(id) {
  const folder = findFolderById(state.folders, id);
  if (!folder || !modalNewTheme) return;
  _editFolderId = id;
  _folderModalMode = 'edit';

  const parentWrap = document.getElementById('new-folder-parent-wrap');
  if (parentWrap) parentWrap.style.display = 'none';
  const modalTitle = document.getElementById('new-folder-modal-title');
  if (modalTitle) modalTitle.textContent = 'Renommer le dossier';
  if (btnConfirmNewTheme) btnConfirmNewTheme.textContent = 'Renommer';

  const seasonCb = document.getElementById('new-folder-numbering-season');
  const episodeCb = document.getElementById('new-folder-numbering-episode');
  const numberingWrap = document.getElementById('new-folder-numbering-wrap');
  const numberingNumber = document.getElementById('new-folder-numbering-number');
  _applyNumberingChecksVisibility(_isFolderBingo(folder), seasonCb, episodeCb);
  if (folder.numbering) {
    if (seasonCb) seasonCb.checked = folder.numbering.type === 'season';
    if (episodeCb) episodeCb.checked = folder.numbering.type === 'episode';
    if (numberingWrap) numberingWrap.classList.remove('hidden');
    if (numberingNumber) numberingNumber.value = folder.numbering.number;
    newThemeNameInput.value = folder.numbering.subtitle || '';
  } else {
    if (seasonCb) seasonCb.checked = false;
    if (episodeCb) episodeCb.checked = false;
    if (numberingWrap) numberingWrap.classList.add('hidden');
    if (numberingNumber) numberingNumber.value = '';
    newThemeNameInput.value = folder.name;
  }
  const numberingLabel = document.getElementById('new-folder-numbering-label');
  if (numberingLabel) numberingLabel.value = _folderNumberingLabel(folder);
  _updateNamePrefixPreview(seasonCb, episodeCb, numberingNumber, newThemeNameInput, document.getElementById('new-folder-name-prefix'), numberingLabel);
  modalNewTheme.classList.remove('hidden');
  setTimeout(() => { newThemeNameInput.focus(); newThemeNameInput.select(); }, 50);
}

// "Dupliquer" un dossier : même modal complète, préremplie avec la numérotation du dossier source et
// le numéro déjà auto-incrémenté (modifiable avant validation) — le préfixe S01/Ep01 s'affiche en
// grisé dans le champ nom comme pour créer/renommer.
// andArchive : "Dupliquer et archiver" (menu d'options d'un bingo) — même fenêtre, l'original est archivé
// une fois la copie créée (cf confirmNewTheme). Remis à false à la fermeture (closeNewThemeModal).
let _duplicateAndArchive = false;
function openDuplicateFolderModalFull(id, andArchive = false) {
  const folder = findFolderById(state.folders, id);
  if (!folder || !modalNewTheme) return;
  _editFolderId = id;
  _folderModalMode = 'duplicate';
  _duplicateAndArchive = !!andArchive;

  const parentWrap = document.getElementById('new-folder-parent-wrap');
  if (parentWrap) parentWrap.style.display = 'none';
  const modalTitle = document.getElementById('new-folder-modal-title');
  if (modalTitle) modalTitle.textContent = andArchive ? 'Dupliquer et archiver' : 'Dupliquer le dossier';
  if (btnConfirmNewTheme) btnConfirmNewTheme.textContent = andArchive ? 'Dupliquer et archiver' : 'Dupliquer';

  const seasonCb = document.getElementById('new-folder-numbering-season');
  const episodeCb = document.getElementById('new-folder-numbering-episode');
  const numberingWrap = document.getElementById('new-folder-numbering-wrap');
  const numberingNumber = document.getElementById('new-folder-numbering-number');
  _applyNumberingChecksVisibility(_isFolderBingo(folder), seasonCb, episodeCb);
  if (folder.numbering) {
    const parent = findParentFolder(state.folders, id);
    const siblings = parent ? (parent.folders || []) : (state.folders || []);
    if (seasonCb) seasonCb.checked = folder.numbering.type === 'season';
    if (episodeCb) episodeCb.checked = folder.numbering.type === 'episode';
    if (numberingWrap) numberingWrap.classList.remove('hidden');
    if (numberingNumber) numberingNumber.value = _nextFolderNumber(siblings, folder.numbering.type);
    newThemeNameInput.value = folder.numbering.subtitle || '';
  } else {
    if (seasonCb) seasonCb.checked = false;
    if (episodeCb) episodeCb.checked = false;
    if (numberingWrap) numberingWrap.classList.add('hidden');
    if (numberingNumber) numberingNumber.value = '';
    newThemeNameInput.value = '';
  }
  const numberingLabel = document.getElementById('new-folder-numbering-label');
  if (numberingLabel) numberingLabel.value = _folderNumberingLabel(folder);
  _updateNamePrefixPreview(seasonCb, episodeCb, numberingNumber, newThemeNameInput, document.getElementById('new-folder-name-prefix'), numberingLabel);
  modalNewTheme.classList.remove('hidden');
  setTimeout(() => { newThemeNameInput.focus(); newThemeNameInput.select(); }, 50);
}

function closeNewThemeModal() {
  if (modalNewTheme) modalNewTheme.classList.add('hidden');
  _editFolderId = null;
  _folderModalMode = 'create';
  // Sans ce reset, annuler un "+ Bingo" laissait le flag à true : le prochain "+ Dossier" rouvrait
  // la modale en mode "NOUVEAU BINGO" (section grille visible) au lieu d'un dossier simple.
  _homeNewGridAfterFolder = false;
  _duplicateAndArchive = false;
}

function confirmNewTheme() {
  const seasonCb = document.getElementById('new-folder-numbering-season');
  const episodeCb = document.getElementById('new-folder-numbering-episode');
  const numberingNumber = document.getElementById('new-folder-numbering-number');
  const type = _readNumberingType(seasonCb, episodeCb);
  const subtitle = newThemeNameInput.value.trim();
  let numbering = null;
  let name;
  if (type) {
    const num = parseInt(numberingNumber.value, 10);
    if (!num || num < 1) { numberingNumber.focus(); return; }
    // Texte avant le numéro gardé tel quel (pas de trim) : un espace final est voulu ("Saison " → "Saison 01").
    const numberingLabel = document.getElementById('new-folder-numbering-label');
    numbering = { type, number: num, subtitle, label: numberingLabel ? numberingLabel.value : _defaultNumberingLabel(type) };
    name = formatNumberedFolderName(numbering);
  } else {
    if (_folderModalMode !== 'duplicate' && !subtitle) { newThemeNameInput.focus(); return; }
    name = subtitle;
  }
  if (_folderModalMode === 'edit' && _editFolderId) {
    const folder = findFolderById(state.folders, _editFolderId);
    closeNewThemeModal();
    if (folder) {
      folder.name = name;
      folder.numbering = numbering;
      touchFolderChain(folder.id);
      _bingoSaveIndex();
      renderAllFolders();
    }
    return;
  }
  if (_folderModalMode === 'duplicate' && _editFolderId) {
    const srcId = _editFolderId;
    const andArchive = _duplicateAndArchive; // lu avant closeNewThemeModal, qui le remet à false
    closeNewThemeModal();
    // "Dupliquer et archiver" : l'original est archivé APRÈS la copie (re-résolu par id après l'await) ;
    // archiveFolder lui retire la soirée en cours s'il l'était (la copie ne la reprend pas, choix utilisateur).
    duplicateFolder(srcId, name, numbering).then(() => {
      if (!andArchive) return;
      const src = findFolderById(state.folders, srcId);
      if (src && !src.archived) archiveFolder(srcId);
    });
    return;
  }
  const sel = document.getElementById('new-folder-parent-select');
  const parentId = (sel && sel.value) ? sel.value : null;
  // "Nouveau Bingo" : lire la section grille fusionnée AVANT de fermer le modal (closeNewThemeModal
  // ne vide pas ces champs, mais autant lire pendant qu'ils sont là).
  const fromHome = _homeNewGridAfterFolder;
  const stayOnFoldersPage = _folderModalStayOnFoldersPage;
  let gridNames = [];
  if (fromHome) {
    const checked = [...document.querySelectorAll('#new-folder-grid-wrap .grid-name-preset-check input:checked')].map(cb => cb.value);
    const gridNameInput = document.getElementById('new-folder-grid-name-input');
    gridNames = checked.length > 0 ? checked : [(gridNameInput?.value.trim()) || 'Grille 1'];
  }
  closeNewThemeModal();
  const folder = createFolder(name, parentId, numbering, fromHome ? 'bingo' : 'folder', stayOnFoldersPage);
  if (fromHome && folder) {
    // Grilles créées dans le bingo retourné par createFolder — pas dans activeFolder(), qui vaut le
    // parent quand un emplacement autre que la racine est choisi (les grilles n'étaient alors jamais créées).
    // Par id : l'objet `folder` est déjà périmé après le _bingoSaveIndex() de createFolder.
    gridNames.forEach(gname => createGrid(gname, folder.id, MAX_SIZE));
    // Nouveau bingo : cadre Cases toujours sur l'onglet "Actives".
    document.querySelector('.tab-btn[data-tab="active"]')?.click();
    // Rejoindre directement le Bingo qu'on vient de créer (comme "Rejoindre Bingo"), y compris depuis
    // la page Dossiers (demandé 2026-11-05 ; avant, on y restait).
    if (typeof _homeGoToBingoFolder === 'function') _homeGoToBingoFolder(folder.id);
  }
}

if (btnConfirmNewTheme) btnConfirmNewTheme.addEventListener('click', confirmNewTheme);
if (newThemeNameInput) newThemeNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') confirmNewTheme();
  if (e.key === 'Escape') closeNewThemeModal();
});

_wireNumberingChecks(
  document.getElementById('new-folder-numbering-season'),
  document.getElementById('new-folder-numbering-episode'),
  document.getElementById('new-folder-numbering-wrap'),
  document.getElementById('new-folder-numbering-number'),
  newThemeNameInput,
  document.getElementById('new-folder-name-prefix'),
  document.getElementById('new-folder-numbering-label')
);

// "Renommer" et "Dupliquer" utilisent tous deux désormais la modal complète (numérotation + nom),
// voir openEditFolderModal / openDuplicateFolderModalFull.
function openRenameFolderModal(id) { openEditFolderModal(id); }
function openDuplicateFolderModal(id) { openDuplicateFolderModalFull(id); }

// ──────────────────────────────────────────────
// Modale — déplacer un dossier
// ──────────────────────────────────────────────
let _moveFolderId = null;

function _buildFolderSelectOptions(sel, excludeId) {
  sel.innerHTML = '';
  const rootOpt = document.createElement('option');
  rootOpt.value = '';
  rootOpt.textContent = '— Racine —';
  sel.appendChild(rootOpt);
  function _add(folders, depth) {
    (folders || []).filter(f => f.id !== excludeId).forEach(f => {
      // Exclure aussi les descendants du dossier déplacé
      if (excludeId && findFolderById([f], excludeId)) return;
      // Un dossier-bingo ne peut jamais recevoir de sous-dossier/bingo : exclu comme cible,
      // sans récursion dans ses enfants (il n'en a jamais).
      if (_isFolderBingo(f)) return;
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = '  '.repeat(depth) + f.name;
      sel.appendChild(opt);
      _add(f.folders, depth + 1);
    });
  }
  _add(state.folders, 0);
}

function openMoveFolderModal(id) {
  _moveFolderId = id;
  const sel = document.getElementById('move-folder-target-select');
  if (sel) _buildFolderSelectOptions(sel, id);

  // Sélectionner le parent actuel
  const curParent = findParentFolder(state.folders, id);
  if (sel) sel.value = curParent ? curParent.id : '';
  // Arbre sans le dossier déplacé (donc sans ses descendants) ni les bingos — mêmes exclusions que le select.
  const dropdownBtn = document.getElementById('move-folder-target-dropdown-btn');
  if (sel && dropdownBtn) _setupFolderTreeDropdown(sel, dropdownBtn, state.folders || [], '— Racine —', 'fp_movefolder_collapsed', f => f.id === id || _isFolderBingo(f), true);

  const choiceDiv = document.getElementById('move-folder-elements-choice');
  if (choiceDiv) choiceDiv.style.display = 'none';

  const modal = document.getElementById('modal-move-folder');
  if (modal) modal.classList.remove('hidden');
}

function closeMoveFolderModal() {
  const modal = document.getElementById('modal-move-folder');
  if (modal) modal.classList.add('hidden');
  _moveFolderId = null;
}

function confirmMoveFolder() {
  if (!_moveFolderId) return;
  const sel = document.getElementById('move-folder-target-select');
  const targetId = sel ? (sel.value || null) : null;

  moveFolder(_moveFolderId, targetId);
  closeMoveFolderModal();
}

(function() {
  const btnConfirm = document.getElementById('btn-confirm-move-folder');
  if (btnConfirm) btnConfirm.addEventListener('click', confirmMoveFolder);
})();

// ──────────────────────────────────────────────
// Modale "Preset cases" (même modale depuis la page Dossiers et le panneau Cases) : liste des presets
// enregistrés, rangés dans des dossiers à 1 niveau, + volet droit d'édition. Les presets cochés sont
// importés dans le dossier cible (menu au même rendu que le menu Chemin, seuls les bingos sont choisissables).
// ──────────────────────────────────────────────
const _elementPresetsChecked = new Set(); // ids des presets cochés pour l'import
// Presets cochés "à moitié" (cases cochées une à une dans le volet droit) : presetId → Set des textes
// cochés (minuscules, trim). Un preset est soit entier (_elementPresetsChecked), soit ici, soit aucun.
const _elementPresetsPartial = new Map();
let _elementPresetsTarget = null;         // id du dossier-bingo cible
let _elementPresetPendingDelete = null;   // id du preset/dossier dont la confirmation de suppression est affichée

// Favoris : personnels (prefs Firebase par utilisateur), { [presetId]: true }. Toujours en haut de la
// liste, sortis de leur dossier.
let _favElementPresetIds = {};

function _isFavElementPreset(id) { return !!_favElementPresetIds[id]; }

function _setFavElementPreset(id, fav) {
  if (fav) _favElementPresetIds[id] = true; else delete _favElementPresetIds[id];
  // Un objet vide est supprimé par Firebase : on écrit null explicitement dans ce cas.
  saveUserPrefs({ favElementPresets: Object.keys(_favElementPresetIds).length ? _favElementPresetIds : null });
}

// Arbre du menu "Dossier cible" : seuls les dossiers-bingo ont des cases, on ne garde donc que les
// branches qui en contiennent (les dossiers conteneurs restent affichés pour la hiérarchie).
// Archivés compris (affichés en grisé, demandé 2026-11-30).
function _buildElementPresetTargetTree(folders) {
  return (folders || []).map(f => {
    const children = _buildElementPresetTargetTree(f.folders);
    const isBingo = _isFolderBingo(f);
    if (!isBingo && children.length === 0) return null;
    return { id: f.id, name: f.name, updatedAt: f.updatedAt, archived: !!f.archived, isBingo, folders: children };
  }).filter(Boolean);
}

function _elementPresetsTargetId() {
  return _elementPresetsTarget || '';
}

function _setElementPresetsTarget(id) {
  _elementPresetsTarget = id || null;
  const path = _elementPresetsTarget ? getFolderPath(state.folders, _elementPresetsTarget) : [];
  document.getElementById('element-preset-target-label').textContent =
    path.length ? path.map(f => f.name).join(' \\ ') : '— Choisir un bingo —';
  _refreshElementPresetsButtons();
}

// Menu "Dossier cible" : même rendu et même comportement que le menu Chemin du Bingo
// (_renderPathMenuRows) — clic sur une ligne = choisir ce bingo / (dé)plier ce dossier, sans fermer
// le menu ; seul un clic à l'extérieur le referme. Même bouton de tri (4 modes), mémorisé à part.
const _elementPresetTargetMenu = document.getElementById('element-preset-target-menu');
const _elementPresetTargetBtn = document.getElementById('element-preset-target-btn');

// Navigation comme le cadre Dossiers (2026-11-30) : fil d'Ariane "Racine \ …" en haut, seul le contenu
// du dossier ouvert (_presetTargetNavId) est listé ; clic dossier = l'ouvrir, clic bingo = le choisir.
let _presetTargetNavId = null;
function _renderElementPresetTargetMenuRows(menu, resetPathExpansion) {
  menu.querySelectorAll('.tl-path-menu-row, .menu-breadcrumb').forEach(el => el.remove());
  const sortMode = _ensurePathMenuSortBtn(menu, 'elementPresetTargetSortMode', () => _renderElementPresetTargetMenuRows(menu));
  const sortList = list => _sortFoldersList(list, sortMode);

  const tree = _buildElementPresetTargetTree(state.folders);
  const targetId = _elementPresetsTargetId();
  // À l'ouverture : le dossier qui contient le bingo cible déjà choisi (Racine sinon).
  if (resetPathExpansion) {
    const p = targetId ? getFolderPath(tree, targetId) : [];
    _presetTargetNavId = p.length > 1 ? p[p.length - 2].id : null;
  }
  const navFolder = _presetTargetNavId ? findFolderById(tree, _presetTargetNavId) : null;
  if (!navFolder) _presetTargetNavId = null;

  const openFolder = id => { _presetTargetNavId = id; _renderElementPresetTargetMenuRows(menu); };
  menu.querySelector('.path-menu-sort').after(_menuBreadcrumbEl(navFolder ? getFolderPath(tree, navFolder.id) : [], openFolder));

  const buildRow = folder => {
    const row = document.createElement('div');
    row.className = 'tl-path-menu-row' + (folder.id === targetId ? ' active' : '') + (folder.archived ? ' is-archived' : '');

    const icon = document.createElement('span');
    icon.className = 'tl-path-menu-icon';
    icon.innerHTML = folder.isBingo ? '<i data-lucide="grid-3x3"></i>' : '<i data-lucide="folder"></i>';
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'tl-path-menu-name';
    name.textContent = folder.name;
    row.appendChild(name);

    row.addEventListener('click', () => {
      if (folder.isBingo) { _setElementPresetsTarget(folder.id); _renderElementPresetTargetMenuRows(menu); }
      else openFolder(folder.id);
    });

    menu.appendChild(row);
  };

  const items = sortList((navFolder ? navFolder.folders : tree) || []);
  items.forEach(buildRow);

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tl-path-menu-row';
    empty.style.cssText = 'opacity:0.6;cursor:default;';
    empty.textContent = 'Aucun bingo';
    menu.appendChild(empty);
  }
  if (window.lucide) lucide.createIcons({ root: menu });
}

_elementPresetTargetBtn.addEventListener('click', e => {
  e.stopPropagation();
  if (!_elementPresetTargetMenu.classList.contains('hidden')) {
    _elementPresetTargetMenu.classList.add('hidden');
    return;
  }
  _elementPresetTargetMenu.classList.remove('hidden');
  _positionPathMenu(_elementPresetTargetMenu, _elementPresetTargetBtn);
  _renderElementPresetTargetMenuRows(_elementPresetTargetMenu, true);
});
_elementPresetTargetMenu.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => _elementPresetTargetMenu.classList.add('hidden'));

function _elementPresetsBox() {
  return document.querySelector('#modal-element-presets .modal-box');
}

function _elementPresetPaneOpen() {
  return _elementPresetsBox().classList.contains('pane-open');
}

// Tri commun aux dossiers et aux presets (dans chaque dossier) — choix mémorisé sur l'appareil.
function _elementPresetsSortMode() {
  return _folderSortMode('elementPresetsSortMode');
}

function _sortElementPresetItems(items) {
  const mode = _elementPresetsSortMode();
  const sorted = items.slice();
  if (mode === 'updatedAt' || mode === 'updatedAt-asc') {
    const date = x => x.updatedAt || x.createdAt || 0;
    sorted.sort((a, b) => date(b) - date(a));
  } else {
    sorted.sort((a, b) => (_elementPresetDisplayName(a) || '').localeCompare(_elementPresetDisplayName(b) || '', 'fr', { sensitivity: 'base' }));
  }
  if (mode === 'alpha-desc' || mode === 'updatedAt-asc') sorted.reverse();
  return sorted;
}

const _elementPresetCaseKey = text => (text || '').trim().toLowerCase();

// Textes cochés d'un preset (tous s'il est coché entier, sinon ceux cochés un à un encore présents).
function _elementPresetCheckedTexts(p) {
  const texts = (p.elements || []).filter(t => _elementPresetCaseKey(t));
  if (_elementPresetsChecked.has(p.id)) return texts;
  const part = _elementPresetsPartial.get(p.id);
  return part ? texts.filter(t => part.has(_elementPresetCaseKey(t))) : [];
}

// 'full' | 'partial' | 'none' — calculé sur les cases réelles (une case cochée supprimée ou toutes
// les cases cochées une à une donnent le bon état sans renormaliser les Sets).
function _elementPresetCheckState(p) {
  const total = (p.elements || []).filter(t => _elementPresetCaseKey(t)).length;
  const n = _elementPresetCheckedTexts(p).length;
  if (_elementPresetsChecked.has(p.id) || (total > 0 && n === total)) return 'full';
  return n > 0 ? 'partial' : 'none';
}

function _isElementPresetCaseChecked(presetId, text) {
  if (_elementPresetsChecked.has(presetId)) return true;
  const part = _elementPresetsPartial.get(presetId);
  return !!part && part.has(_elementPresetCaseKey(text));
}

function _uncheckElementPreset(id) {
  _elementPresetsChecked.delete(id);
  _elementPresetsPartial.delete(id);
}

// Coche/décoche une case du preset : le preset passe entier si toutes ses cases sont cochées,
// "à moitié" si certaines, décoché si aucune (même logique que dossier → presets).
function _setElementPresetCaseChecked(presetId, text, on) {
  const p = getElementPresets().find(x => x.id === presetId);
  if (!p) return;
  const keys = new Set((p.elements || []).map(_elementPresetCaseKey).filter(Boolean));
  const sel = new Set(_elementPresetCheckedTexts(p).map(_elementPresetCaseKey));
  const key = _elementPresetCaseKey(text);
  if (on) sel.add(key); else sel.delete(key);
  _uncheckElementPreset(presetId);
  const kept = [...sel].filter(k => keys.has(k));
  if (kept.length && kept.length === keys.size) _elementPresetsChecked.add(presetId);
  else if (kept.length) _elementPresetsPartial.set(presetId, new Set(kept));
}

// Textes à importer : presets entiers + cases cochées une à une, sans doublon (insensible à la casse).
function _elementPresetsTextsToImport() {
  const seen = new Set();
  const out = [];
  getElementPresets().forEach(p => _elementPresetCheckedTexts(p).forEach(t => {
    const k = _elementPresetCaseKey(t);
    if (!seen.has(k)) { seen.add(k); out.push(t); }
  }));
  return out;
}

function _refreshElementPresetsButtons() {
  const targetId = _elementPresetsTargetId();
  const n = _elementPresetsTextsToImport().length;
  const importBtn = document.getElementById('btn-import-element-presets');
  importBtn.disabled = !targetId || n === 0;
  importBtn.textContent = n > 0 ? `Importer (${n})` : 'Importer';
  document.getElementById('btn-element-preset-from-target').disabled = !targetId;
}

function renderElementPresetList() {
  const list = document.getElementById('element-presets-list');
  if (!list) return;
  list.innerHTML = '';
  const presets = getElementPresets();
  const folders = getElementPresetFolders();
  const folderIds = new Set(folders.map(f => f.id));
  const favs = presets.filter(p => _isFavElementPreset(p.id));
  const others = presets.filter(p => !_isFavElementPreset(p.id));
  _sortElementPresetItems(favs).forEach(p => list.appendChild(_buildElementPresetRow(p)));
  _sortElementPresetItems(folders).forEach(f => {
    list.appendChild(_buildElementPresetFolderRow(f, _sortElementPresetItems(others.filter(p => p.folderId === f.id))));
  });
  _sortElementPresetItems(others.filter(p => !folderIds.has(p.folderId))).forEach(p => list.appendChild(_buildElementPresetRow(p)));
  if (!presets.length && !folders.length) {
    const empty = document.createElement('div');
    empty.className = 'element-presets-empty';
    empty.textContent = 'Aucun preset';
    list.appendChild(empty);
  }
  // Titre du volet : le nom complet change si le dossier du preset ouvert est renommé/changé.
  if (_elementPresetPaneOpen()) _updateElementPresetEditTitle();
  _refreshElementPresetsButtons();
  if (window.lucide) lucide.createIcons({ root: list });
}

function _buildElementPresetCtxBtn(onOpen) {
  const ctxBtn = document.createElement('button');
  ctxBtn.className = 'fp-folder-ctx-btn';
  ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
  ctxBtn.addEventListener('click', e => { e.stopPropagation(); onOpen(ctxBtn, e); });
  return ctxBtn;
}

// Bloc "Supprimer … ? [Supprimer] [Annuler]" affiché sous la ligne concernée (pas de confirm() natif).
function _buildElementPresetDeleteConfirm(message, onConfirm) {
  const box = document.createElement('div');
  box.className = 'element-preset-delete-confirm';
  box.addEventListener('click', e => e.stopPropagation());

  const text = document.createElement('div');
  text.textContent = message;
  box.appendChild(text);

  const actions = document.createElement('div');
  actions.className = 'element-preset-delete-confirm-actions';
  const yes = document.createElement('button');
  yes.className = 'btn-action btn-reset';
  yes.textContent = 'Supprimer';
  yes.addEventListener('click', () => { _elementPresetPendingDelete = null; onConfirm(); });
  const no = document.createElement('button');
  no.className = 'btn-action btn-secondary';
  no.textContent = 'Annuler';
  no.addEventListener('click', () => { _elementPresetPendingDelete = null; renderElementPresetList(); });
  actions.appendChild(yes);
  actions.appendChild(no);
  box.appendChild(actions);
  return box;
}

function _deleteElementPresetConfirmed(id) {
  deleteElementPreset(id);
  _uncheckElementPreset(id);
  if (_isFavElementPreset(id)) _setFavElementPreset(id, false);
  if (_elementPresetEditId === id) _closeElementPresetPane();
  renderElementPresetList();
}

function _deleteElementPresetFolderConfirmed(folderId) {
  const inside = getElementPresets().filter(p => p.folderId === folderId);
  inside.forEach(p => {
    _uncheckElementPreset(p.id);
    if (_isFavElementPreset(p.id)) delete _favElementPresetIds[p.id];
  });
  if (inside.length) saveUserPrefs({ favElementPresets: Object.keys(_favElementPresetIds).length ? _favElementPresetIds : null });
  if (inside.some(p => p.id === _elementPresetEditId)) _closeElementPresetPane();
  state.elementPresets = getElementPresets().filter(p => p.folderId !== folderId);
  state.elementPresetFolders = getElementPresetFolders().filter(x => x.id !== folderId);
  _bingoSaveIndex();
  renderElementPresetList();
}

// Retourne un fragment : la ligne + (éventuellement) sa confirmation de suppression juste dessous.
function _buildElementPresetRow(p) {
  const frag = document.createDocumentFragment();
  const row = document.createElement('div');
  row.className = 'fp-folder-row element-preset-row' + (_elementPresetPaneOpen() && _elementPresetEditId === p.id ? ' selected' : '');
  row.dataset.itemId = p.id;

  const cb = document.createElement('input');
  cb.type = 'checkbox';
  const checkState = _elementPresetCheckState(p);
  cb.checked = checkState === 'full';
  cb.indeterminate = checkState === 'partial';
  cb.addEventListener('click', e => e.stopPropagation());
  cb.addEventListener('change', () => {
    // Coché entier → décoché ; à moitié ou décoché → entier.
    const wasFull = checkState === 'full';
    _uncheckElementPreset(p.id);
    if (!wasFull) _elementPresetsChecked.add(p.id);
    renderElementPresetList(); // met aussi à jour la case du dossier (cochée / à moitié)
    if (_elementPresetPaneOpen() && _elementPresetEditId === p.id) _syncElementPresetCaseChecks();
  });

  const isFav = _isFavElementPreset(p.id);
  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = 'element-preset-fav-btn' + (isFav ? ' active' : '');
  favBtn.innerHTML = '<i data-lucide="star"></i>';
  favBtn.addEventListener('click', e => {
    e.stopPropagation();
    _setFavElementPreset(p.id, !isFav);
    renderElementPresetList();
  });

  const name = document.createElement('span');
  name.className = 'fp-folder-name';
  name.textContent = _elementPresetDisplayName(p);

  const count = document.createElement('span');
  count.className = 'element-preset-count';
  count.textContent = (p.elements || []).length;

  row.appendChild(cb);
  row.appendChild(favBtn);
  row.appendChild(name);
  row.appendChild(count);
  row.appendChild(_buildElementPresetCtxBtn((btn, e) => _openElementPresetCtxMenu(p, btn, e)));

  // Clic sur la ligne : ouvre le preset dans le volet droit (re-clic sur le preset ouvert = replie).
  row.addEventListener('click', () => {
    if (_elementPresetPaneOpen() && _elementPresetEditId === p.id) { _closeElementPresetPane(); renderElementPresetList(); }
    else _openElementPresetPane(p.id);
  });
  row.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); _openElementPresetCtxMenu(p, null, e); });

  frag.appendChild(row);
  if (_elementPresetPendingDelete === p.id) {
    frag.appendChild(_buildElementPresetDeleteConfirm(`Supprimer le preset « ${_elementPresetDisplayName(p)} » ?`, () => _deleteElementPresetConfirmed(p.id)));
  }
  return frag;
}

function _buildElementPresetFolderRow(f, presets) {
  const wrapper = document.createElement('div');
  const collapseKey = 'elementPresetFolderCollapsed_' + f.id;
  const collapsed = localStorage.getItem(collapseKey) === '1';

  const row = document.createElement('div');
  row.className = 'fp-folder-row element-preset-row';
  row.dataset.itemId = f.id;

  // Cochée si tous ses presets le sont, "à moitié" si seulement certains. Clic = tout cocher, ou tout
  // décocher si tout était déjà coché.
  const inFolder = getElementPresets().filter(p => p.folderId === f.id);
  const allIds = inFolder.map(p => p.id);
  const nChecked = inFolder.filter(p => _elementPresetCheckState(p) === 'full').length;
  const anyPartial = inFolder.some(p => _elementPresetCheckState(p) === 'partial');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.disabled = allIds.length === 0;
  cb.checked = allIds.length > 0 && nChecked === allIds.length;
  cb.indeterminate = !cb.checked && (nChecked > 0 || anyPartial);
  cb.addEventListener('click', e => e.stopPropagation());
  cb.addEventListener('change', () => {
    const checkAll = nChecked < allIds.length;
    allIds.forEach(id => { _uncheckElementPreset(id); if (checkAll) _elementPresetsChecked.add(id); });
    renderElementPresetList();
    if (_elementPresetPaneOpen() && allIds.includes(_elementPresetEditId)) _syncElementPresetCaseChecks();
  });

  const arrow = document.createElement('span');
  arrow.className = 'fp-folder-arrow' + (collapsed ? ' collapsed' : '');
  arrow.innerHTML = '<i data-lucide="chevron-down"></i>';

  const icon = document.createElement('span');
  icon.className = 'fp-folder-icon';
  icon.innerHTML = collapsed ? '<i data-lucide="folder-closed"></i>' : '<i data-lucide="folder-open"></i>';

  const name = document.createElement('span');
  name.className = 'fp-folder-name';
  name.textContent = f.name;

  const count = document.createElement('span');
  count.className = 'element-preset-count';
  count.textContent = presets.length;

  row.appendChild(cb);
  row.appendChild(arrow);
  row.appendChild(icon);
  row.appendChild(name);
  row.appendChild(count);
  row.appendChild(_buildElementPresetCtxBtn((btn, e) => _openElementPresetFolderCtxMenu(f, btn, e)));

  row.addEventListener('click', () => {
    localStorage.setItem(collapseKey, collapsed ? '0' : '1');
    renderElementPresetList();
  });
  row.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); _openElementPresetFolderCtxMenu(f, null, e); });

  wrapper.appendChild(row);
  if (_elementPresetPendingDelete === f.id) {
    // Compte tous les presets du dossier, favoris compris (ils sont affichés en haut mais supprimés aussi).
    const inside = getElementPresets().filter(p => p.folderId === f.id);
    const favCount = inside.filter(p => _isFavElementPreset(p.id)).length;
    let msg = `Supprimer le dossier « ${f.name} »`;
    if (inside.length) {
      msg += ` et ses ${inside.length} preset${inside.length > 1 ? 's' : ''}`;
      if (favCount) msg += ` (dont ${favCount} favori${favCount > 1 ? 's' : ''})`;
    }
    wrapper.appendChild(_buildElementPresetDeleteConfirm(msg + ' ?', () => _deleteElementPresetFolderConfirmed(f.id)));
  }

  const children = document.createElement('div');
  children.className = 'fp-children' + (collapsed ? ' collapsed' : '');
  presets.forEach(p => children.appendChild(_buildElementPresetRow(p)));
  wrapper.appendChild(children);
  return wrapper;
}

function _openElementPresetCtxMenu(p, anchorEl, e) {
  const { addItem, addSep } = _tlMakeCtxMenu(anchorEl, e);
  addItem('list', 'Modifier', false, () => _openElementPresetPane(p.id));
  addItem('pencil', 'Renommer', false, () => _startRenameElementPresetItem(p));
  if (getElementPresetFolders().length > 0) addItem('move', 'Déplacer', false, () => _openElementPresetMoveMenu(p));
  addSep();
  addItem('trash-2', 'Supprimer', true, () => { _elementPresetPendingDelete = p.id; renderElementPresetList(); });
}

// Sous-menu "Déplacer" : ancré sur la ligne du preset (le 1er menu est déjà fermé à ce stade).
function _openElementPresetMoveMenu(p) {
  const row = document.querySelector(`#element-presets-list [data-item-id="${p.id}"]`);
  const { addItem } = _tlMakeCtxMenu(row, null);
  const folders = getElementPresetFolders();
  const moveTo = folderId => {
    // Relu par id : chaque snapshot d'index Firebase (y compris l'écho de nos propres écritures)
    // remplace state.elementPresets par de nouveaux objets — `p` peut être périmé à ce stade.
    const live = getElementPresets().find(x => x.id === p.id);
    if (!live) return;
    if (folderId) live.folderId = folderId; else delete live.folderId;
    _touchElementPreset(live);
    _bingoSaveIndex();
    renderElementPresetList();
  };
  if (folders.some(f => f.id === p.folderId)) addItem('house', 'Hors dossier', false, () => moveTo(null));
  _sortElementPresetItems(folders).filter(f => f.id !== p.folderId)
    .forEach(f => addItem('folder-closed', f.name, false, () => moveTo(f.id)));
}

function _openElementPresetFolderCtxMenu(f, anchorEl, e) {
  const { addItem, addSep } = _tlMakeCtxMenu(anchorEl, e);
  addItem('pencil', 'Renommer', false, () => _startRenameElementPresetItem(f));
  addSep();
  addItem('trash-2', 'Supprimer', true, () => { _elementPresetPendingDelete = f.id; renderElementPresetList(); });
}

// Renommage inline (preset ou dossier) : le nom de la ligne devient un champ texte, Enter/clic
// ailleurs valide, Escape annule.
function _startRenameElementPresetItem(item) {
  const row = document.querySelector(`#element-presets-list [data-item-id="${item.id}"]`);
  const span = row && row.querySelector('.fp-folder-name');
  if (!span) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'element-preset-rename-input';
  input.value = item.name; // nom court : le préfixe du dossier n'est jamais stocké
  input.maxLength = 40;
  input.addEventListener('click', e => e.stopPropagation());
  const commit = () => {
    const newName = input.value.trim();
    // Relu par id (cf _openElementPresetMoveMenu) : `item` peut être périmé après un snapshot d'index.
    const live = getElementPresets().find(x => x.id === item.id) || getElementPresetFolders().find(x => x.id === item.id);
    if (live && newName && newName !== live.name) {
      live.name = newName;
      if (getElementPresets().includes(live)) _touchElementPreset(live); else live.updatedAt = Date.now();
      _bingoSaveIndex();
      if (_elementPresetPaneOpen() && _elementPresetEditId === item.id) {
        document.getElementById('element-preset-edit-name').value = newName;
      }
    }
    renderElementPresetList();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { input.removeEventListener('blur', commit); renderElementPresetList(); }
  });
  span.replaceWith(input);
  input.focus();
  input.select();
}

function openElementPresetsModal(targetId) {
  const tree = _buildElementPresetTargetTree(state.folders);
  const isEligible = (folders, id) => (folders || []).some(f => (f.isBingo && f.id === id) || isEligible(f.folders, id));
  _setElementPresetsTarget(targetId && isEligible(tree, targetId) ? targetId : null);
  _setSortBtn(document.getElementById('element-presets-sort-btn'), _elementPresetsSortMode());
  _elementPresetsChecked.clear();
  _elementPresetsPartial.clear();
  _elementPresetPendingDelete = null;
  _closeElementPresetPane();
  renderElementPresetList();
  document.getElementById('modal-element-presets').classList.remove('hidden');
}

function closeElementPresetsModal() {
  document.getElementById('modal-element-presets').classList.add('hidden');
  _elementPresetTargetMenu.classList.add('hidden');
  _closeElementPresetPane();
  _elementPresetsChecked.clear();
  _elementPresetsPartial.clear();
  _elementPresetPendingDelete = null;
  // Les tags du panneau Cases sont les noms des presets : à rafraîchir après toute modification.
  renderElements();
}

document.getElementById('element-presets-sort-btn').addEventListener('click', e => {
  const btn = e.currentTarget;
  _openSortMenu(btn, _SORT_MODES, _elementPresetsSortMode(), mode => {
    localStorage.setItem('elementPresetsSortMode', mode);
    _setSortBtn(btn, mode);
    renderElementPresetList();
  });
});

document.getElementById('btn-new-element-preset').addEventListener('click', () => _openElementPresetPane(null));

document.getElementById('btn-new-element-preset-folder').addEventListener('click', () => {
  const now = Date.now();
  const folder = { id: uid(), name: 'Nouveau dossier', createdAt: now, updatedAt: now };
  getElementPresetFolders().push(folder);
  _bingoSaveIndex();
  renderElementPresetList();
  _startRenameElementPresetItem(folder);
});

// Volet droit : ajoute au preset ouvert (nouveau ou existant) les cases du dossier cible qu'il ne
// contient pas encore (comparaison insensible à la casse). Sauvegarde auto via _commitElementPresetEdit
// (un nouveau preset n'est créé qu'une fois un nom saisi).
document.getElementById('btn-element-preset-from-target').addEventListener('click', async () => {
  const targetId = _elementPresetsTargetId();
  if (!targetId) return;
  await _bingoEnsureFoldersLoaded([targetId]);
  const f = findFolderById(state.folders, targetId);
  const existing = new Set(_elementPresetEditTexts.map(t => t.trim().toLowerCase()));
  ((f && f.elements) || []).forEach(e => {
    const text = (e.text || '').trim();
    if (text && !existing.has(text.toLowerCase())) {
      _elementPresetEditTexts.push(text);
      _elementPresetEditDates.push(Date.now());
      existing.add(text.toLowerCase());
    }
  });
  _renderElementPresetEditList();
  _commitElementPresetEdit();
});

document.getElementById('btn-import-element-presets').addEventListener('click', async () => {
  const targetId = _elementPresetsTargetId();
  const texts = _elementPresetsTextsToImport();
  if (!targetId || texts.length === 0) return;
  await _bingoEnsureFoldersLoaded([targetId]);
  const added = importElementTexts(texts, targetId);
  closeElementPresetsModal();
  if (added === 0) uiAlert('Toutes les cases existent déjà dans ce dossier.', 'Preset cases');
});

// ──────────────────────────────────────────────
// Volet droit de la modale "Preset cases" — édition d'un preset (nom + liste de cases individuelles,
// comme le panneau Cases)
// ──────────────────────────────────────────────
let _elementPresetEditId = null; // null = nouveau preset
let _elementPresetEditTexts = [];
let _elementPresetEditDates = []; // date de modification de chaque case (même index que _elementPresetEditTexts)

function _updateElementPresetEditTitle() {
  const titleEl = document.getElementById('element-preset-edit-title');
  if (!titleEl) return;
  const preset = _elementPresetEditId && getElementPresets().find(p => p.id === _elementPresetEditId);
  const base = preset ? `Modifier « ${_elementPresetDisplayName(preset)} »` : 'Nouveau preset';
  titleEl.textContent = `${base} (${_elementPresetEditTexts.length})`;
}

function _renderElementPresetEditList() {
  const list = document.getElementById('element-preset-edit-list');
  if (!list) return;
  _updateElementPresetEditTitle();

  // Le champ d'ajout sert aussi de recherche (même principe que le panneau Cases, cf. renderElements) :
  // filtre la liste affichée sans toucher à _elementPresetEditTexts (les index d'origine restent
  // valides pour éditer/supprimer). Tri : mêmes 4 modes que Dossiers (date = modification de la case ;
  // à date égale, l'ordre d'ajout départage).
  const searchInput = document.getElementById('element-preset-edit-input');
  const searchText = searchInput ? _searchNorm(searchInput.value.trim()) : '';
  const mode = _folderSortMode('elementPresetCasesSortMode');
  const entries = _elementPresetEditTexts
    .map((text, idx) => ({ text, idx, date: _elementPresetEditDates[idx] || 0 }))
    .filter(e => !searchText || _searchNorm(e.text).includes(searchText));
  if (mode === 'updatedAt' || mode === 'updatedAt-asc') entries.sort((a, b) => (b.date - a.date) || (b.idx - a.idx));
  else entries.sort((a, b) => a.text.localeCompare(b.text, 'fr', { sensitivity: 'base' }));
  if (mode === 'alpha-desc' || mode === 'updatedAt-asc') entries.reverse();

  list.innerHTML = '';
  entries.forEach(({ text, idx }) => list.appendChild(_buildElementPresetEditItem(text, idx)));
  if (window.lucide) lucide.createIcons({ root: list });
}

// Met à jour sur place les cases à cocher du volet droit (sans re-rendre la liste ni rejouer son animation).
function _syncElementPresetCaseChecks() {
  if (!_elementPresetEditId) return;
  document.querySelectorAll('#element-preset-edit-list .element-preset-case-check').forEach(cb => {
    cb.checked = _isElementPresetCaseChecked(_elementPresetEditId, cb.dataset.key);
  });
}

function _buildElementPresetEditItem(text, idx) {
  const li = document.createElement('li');
  li.className = 'element-item';
  li.title = 'Clic gauche : renommer';

  // Case à cocher pour importer cette case seule (preset déjà enregistré uniquement : un preset sans
  // nom n'existe pas encore dans la liste de gauche).
  const presetId = _elementPresetEditId;
  if (presetId && getElementPresets().some(p => p.id === presetId)) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'element-preset-case-check';
    cb.dataset.key = _elementPresetCaseKey(text);
    cb.checked = _isElementPresetCaseChecked(presetId, text);
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      _setElementPresetCaseChecked(presetId, text, cb.checked);
      renderElementPresetList(); // case du preset / du dossier (cochée / à moitié) + bouton Importer
      _syncElementPresetCaseChecks(); // les doublons (même texte) suivent
    });
    li.classList.add('has-case-check');
    li.appendChild(cb);
  }

  const span = document.createElement('span');
  span.className = 'element-text';
  span.textContent = text;
  span.style.cursor = 'text';
  li.appendChild(span);

  const del = document.createElement('button');
  del.className = 'elem-menu-btn';
  del.title = 'Supprimer cette case';
  del.innerHTML = '<i data-lucide="x"></i>';
  del.addEventListener('click', e => {
    e.stopPropagation();
    _elementPresetEditTexts.splice(idx, 1);
    _elementPresetEditDates.splice(idx, 1);
    _renderElementPresetEditList();
    _commitElementPresetEdit();
  });
  li.appendChild(del);

  li.addEventListener('click', e => {
    e.stopPropagation();
    _startEditElementPresetEditText(idx, span, e);
  });

  li.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    if (!getElementPresets().some(p => p.id !== _elementPresetEditId)) return; // aucun autre preset
    const { addItem } = _tlMakeCtxMenu(null, e);
    addItem('copy-plus', 'Ajouter à un autre preset', false, () => _openElementPresetEditTransferMenu(li, idx, false));
    addItem('move', 'Déplacer vers un autre preset', false, () => _openElementPresetEditTransferMenu(li, idx, true));
  });

  return li;
}

// Sous-menu "Ajouter à / Déplacer vers un autre preset" d'une case du volet droit : liste les autres
// presets (même tri que la liste de gauche). Une case déjà présente dans la cible n'y est pas
// dupliquée ; en déplacement, elle est quand même retirée du preset ouvert.
function _openElementPresetEditTransferMenu(li, idx, move) {
  const text = _elementPresetEditTexts[idx];
  if (text === undefined) return;
  const { addItem } = _tlMakeCtxMenu(li, null);
  _sortElementPresetItems(getElementPresets().filter(p => p.id !== _elementPresetEditId)).forEach(p => {
    addItem('tag', _elementPresetDisplayName(p), false, () => {
      // Relu par id (cf _openElementPresetMoveMenu) : `p` peut être périmé après un snapshot d'index.
      const target = getElementPresets().find(x => x.id === p.id);
      if (!target || _elementPresetEditTexts[idx] !== text) return;
      _pushTextToElementPreset(target, text);
      // Une seule écriture d'index : _commitElementPresetEdit sauvegarde aussi la cible modifiée.
      // Sans nom, le preset ouvert n'est pas encore persisté → sauvegarde directe de la cible.
      const named = !!document.getElementById('element-preset-edit-name').value.trim();
      if (move) {
        _elementPresetEditTexts.splice(idx, 1);
        _elementPresetEditDates.splice(idx, 1);
        _renderElementPresetEditList();
      }
      if (move && named) _commitElementPresetEdit();
      else { _bingoSaveIndex(); renderElementPresetList(); }
    });
  });
}

// Édition inline d'une case du preset en cours d'édition, même comportement que startEditElement()
// pour le panneau Cases (textarea remplaçant le span, Enter valide, Escape annule).
function _startEditElementPresetEditText(idx, span, clickEvent) {
  const text = _elementPresetEditTexts[idx];
  if (text === undefined) return;

  const textarea = document.createElement('textarea');
  textarea.className = 'element-edit-input';
  textarea.textContent = text;
  textarea.maxLength = 80;

  const commit = () => {
    const newText = textarea.value.trim();
    if (newText && newText !== text) {
      _elementPresetEditTexts[idx] = newText;
      _elementPresetEditDates[idx] = Date.now();
      // Case cochée une à une : la coche suit le nouveau texte (clé = texte).
      const part = _elementPresetEditId && _elementPresetsPartial.get(_elementPresetEditId);
      if (part && part.has(_elementPresetCaseKey(text))) {
        part.delete(_elementPresetCaseKey(text));
        part.add(_elementPresetCaseKey(newText));
      }
    }
    _renderElementPresetEditList();
    _commitElementPresetEdit();
  };

  textarea.addEventListener('blur', commit);
  textarea.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); textarea.blur(); }
    if (e.key === 'Escape') { textarea.value = text; textarea.blur(); }
  });

  const autoResize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
  };
  textarea.addEventListener('input', autoResize);

  // Curseur exactement au caractère cliqué (cf startEditElement).
  const caret = clickEvent ? _tlCaretOffsetFromClick(span, clickEvent.clientX, clickEvent.clientY) : null;
  span.replaceWith(textarea);
  textarea.focus();
  autoResize();

  if (clickEvent) {
    const position = caret !== null ? caret : textarea.value.length;
    textarea.setSelectionRange(position, position);
  } else {
    textarea.select();
  }
}

// presetId null = nouveau preset, éventuellement pré-rempli (initialTexts, ex. "Depuis la cible").
function _openElementPresetPane(presetId, initialTexts = null) {
  _elementPresetEditId = presetId;
  const preset = presetId ? getElementPresets().find(p => p.id === presetId) : null;
  _elementPresetEditTexts = preset ? (preset.elements || []).slice() : (initialTexts || []).slice();
  _elementPresetEditDates = preset
    ? _elementPresetEditTexts.map((t, i) => (preset.elementDates && preset.elementDates[i]) || 0)
    : _elementPresetEditTexts.map(() => Date.now());
  const nameInput = document.getElementById('element-preset-edit-name');
  nameInput.value = preset ? preset.name : '';
  const editInput = document.getElementById('element-preset-edit-input');
  if (editInput) editInput.value = '';
  _setSortBtn(document.getElementById('element-preset-cases-sort-btn'), _folderSortMode('elementPresetCasesSortMode'));
  _renderElementPresetEditList();
  _elementPresetsBox().classList.add('pane-open');
  renderElementPresetList(); // surbrillance du preset ouvert
  if (!preset) nameInput.focus();
}

function _closeElementPresetPane() {
  _elementPresetsBox().classList.remove('pane-open');
  _elementPresetEditId = null;
  _elementPresetEditTexts = [];
  _elementPresetEditDates = [];
}

// Sauvegarde automatique : appelée après chaque modification (ajout/suppression/renommage case ou
// preset) — pas de bouton "Enregistrer" à part. Tant qu'aucun nom n'est saisi, rien n'est persisté
// (un preset sans nom n'a pas de sens) ; dès qu'un nom existe, crée le preset au premier appel puis
// le met à jour ensuite (_elementPresetEditId bascule de null vers l'id créé).
function _commitElementPresetEdit() {
  const name = document.getElementById('element-preset-edit-name').value.trim();
  if (!name) return;
  if (_elementPresetEditId) {
    updateElementPreset(_elementPresetEditId, name, _elementPresetEditTexts, _elementPresetEditDates);
  } else {
    const now = Date.now();
    const created = { id: uid(), name, ..._cleanElementPresetEntries(_elementPresetEditTexts, _elementPresetEditDates), createdAt: now, updatedAt: now };
    getElementPresets().push(created);
    _bingoSaveIndex();
    _elementPresetEditId = created.id;
    _renderElementPresetEditList(); // le preset existe désormais : cases à cocher affichées
  }
  _updateElementPresetEditTitle(); // le nom peut avoir changé
  renderElementPresetList(); // nom/nombre de cases à jour dans la liste de gauche
}

function _addElementPresetEditText() {
  const input = document.getElementById('element-preset-edit-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  _elementPresetEditTexts.push(text);
  _elementPresetEditDates.push(Date.now());
  input.value = '';
  _renderElementPresetEditList();
  _commitElementPresetEdit();
  input.focus();
}
document.getElementById('btn-element-preset-edit-add').addEventListener('click', _addElementPresetEditText);
document.getElementById('element-preset-edit-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') _addElementPresetEditText();
});
document.getElementById('element-preset-edit-input').addEventListener('input', _renderElementPresetEditList);
document.getElementById('element-preset-cases-sort-btn').addEventListener('click', e => {
  const btn = e.currentTarget;
  _openSortMenu(btn, _SORT_MODES, _folderSortMode('elementPresetCasesSortMode'), mode => {
    localStorage.setItem('elementPresetCasesSortMode', mode);
    _setSortBtn(btn, mode);
    _renderElementPresetEditList();
  });
});
document.getElementById('element-preset-edit-name').addEventListener('input', _commitElementPresetEdit);

// ──────────────────────────────────────────────
// Onglets actifs / archivés
// ──────────────────────────────────────────────
tabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    tabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');

    const tab = btn.dataset.tab;
    listActive.classList.toggle('hidden', tab !== 'active');
    listArchived.classList.toggle('hidden', tab !== 'archived');
    listSuggestions.classList.toggle('hidden', tab !== 'suggestions');
    _clearCasesSel(); // la sélection ne suit pas d'un onglet à l'autre
  });
});

// Panneau Cases : actions sur les cases cochées de l'onglet affiché.
document.getElementById('btn-cases-activate')?.addEventListener('click', () => _casesBulkMove(false));
document.getElementById('btn-cases-archive')?.addEventListener('click', () => _casesBulkMove(true));
document.getElementById('btn-cases-delete')?.addEventListener('click', () => {
  const n = _casesSel.size;
  if (!n) return;
  const txt = document.getElementById('cases-bulk-confirm-text');
  if (txt) txt.textContent = _casesCurrentTab() === 'suggestions'
    ? `Supprimer ${n} idée${n > 1 ? 's' : ''} ?`
    : `Supprimer ${n} case${n > 1 ? 's' : ''} ?`;
  document.getElementById('cases-bulk-confirm')?.classList.remove('hidden');
});
document.getElementById('btn-cases-bulk-confirm-yes')?.addEventListener('click', _casesBulkDelete);
document.getElementById('btn-cases-bulk-confirm-no')?.addEventListener('click', _hideCasesBulkConfirm);
// "Tout" : coche toutes les cases visibles de l'onglet (filtre Tag/recherche compris), ou les
// décoche toutes si elles l'étaient déjà.
document.getElementById('cases-select-all')?.addEventListener('change', () => {
  const list = _casesCurrentList();
  const checks = [...list.querySelectorAll(':scope > .element-item[data-id] > .cases-sel-check')];
  const allSel = checks.length > 0 && checks.every(cb => _casesSel.has(cb.parentElement.dataset.id));
  checks.forEach(cb => {
    const id = cb.parentElement.dataset.id;
    if (allSel) _casesSel.delete(id); else _casesSel.add(id);
    cb.checked = !allSel;
  });
  _hideCasesBulkConfirm();
  _updateCasesBulkUI();
});

// ──────────────────────────────────────────────
// Écouteurs d'événements
// ──────────────────────────────────────────────
btnAdd.addEventListener('click', addElement);
inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') addElement(); });
inputEl.addEventListener('input', renderElements);

// Panneau Cases : dossier cible pré-sélectionné = bingo actif.
document.getElementById('btn-presets-elements-panel').addEventListener('click', () => {
  const s = activeSubtheme();
  if (!s) return;
  openElementPresetsModal(s.id);
});

// Page Dossiers : même modale, sans dossier cible pré-sélectionné.
document.getElementById('folders-page-btn-presets-cases').addEventListener('click', () => openElementPresetsModal(null));

const _elementsFilterTagSelect = document.getElementById('elements-filter-tag-select');
if (_elementsFilterTagSelect) {
  _elementsFilterTagSelect.addEventListener('change', renderElements);
}

btnSizeMinus.addEventListener('click', () => changeSize(-1));
btnSizePlus.addEventListener('click',  () => changeSize(+1));

// Plafonne .cases-sidebar à l'espace réellement visible sous sa position actuelle
// (mesurée, pas un calc(100vh - Npx) déconnecté du control-panel dont la hauteur varie
// avec le nombre de grilles affichées) — sinon le sidebar peut dépasser le bas de
// l'écran quand son contenu (liste de cases) est plus haut que l'espace dispo, et
// provoque un scroll de toute la page.
function _adjustSidebarMaxHeight(sidebar) {
  if (!sidebar) return;
  const top = sidebar.getBoundingClientRect().top;
  const maxH = Math.max(120, window.innerHeight - top - 12);
  sidebar.style.maxHeight = maxH + 'px';
}
window.addEventListener('resize', () => {
  document.querySelectorAll('.cases-sidebar.open').forEach(_adjustSidebarMaxHeight);
});

function openCasesPanel() {
  closeSuggestionsPanel(); // Cases et Suggestions ne sont jamais ouverts ensemble
  const panel = document.getElementById('cases-panel');
  panel.classList.add('open');
  if (_casesPanelDirty) renderElements();
  _adjustSidebarMaxHeight(panel);
}
// Ouvert/fermé uniquement par le bouton Création (cf _setBingoCreationOpen), plus de bouton ni de croix dédiés.
function closeCasesPanel() {
  document.getElementById('cases-panel').classList.remove('open');
}

// ── Suggestions de cases ──
// Liste partagée par tous les épisodes d'un même dossier (périmètre = celui des Stats, cf
// _findStatsScopeFolder : le parent direct du bingo actif, ou le bingo lui-même s'il est à la racine).
// Temps réel : un .on('value') sur le seul périmètre actif, rebranché à chaque changement de bingo
// (appelé depuis _bingoUpdateActiveSeasonSubscription). Gardé actif même panneau fermé, pour le
// compteur de l'onglet Suggestions du panneau Cases (données très légères, texte seul).
// État (_bingoSuggestions/_bingoSuggestionsScopeId/_bingoSuggestionsHandler) : déclaré à côté de
// _dbBingoSuggestions.
function _bingoUpdateSuggestionsSubscription() {
  const folder = activeFolder();
  const scope = _isFolderBingo(folder) ? _findStatsScopeFolder(folder) : null;
  const scopeId = scope ? scope.id : null;
  if (scopeId === _bingoSuggestionsScopeId) return;
  if (_bingoSuggestionsHandler) _dbBingoSuggestions.child(_bingoSuggestionsScopeId).off('value', _bingoSuggestionsHandler);
  _bingoSuggestionsHandler = null;
  _bingoSuggestionsScopeId = scopeId;
  _bingoSuggestions = [];
  if (!scopeId) closeSuggestionsPanel(); // dossier conteneur : bouton masqué, panneau sans objet
  renderSuggestions();
  renderElements();
  if (!scopeId) return;
  _bingoSuggestionsHandler = snapshot => {
    const val = snapshot.val() || {};
    _bingoSuggestions = Object.keys(val)
      .filter(id => val[id] && val[id].text)
      .map(id => ({ id, text: val[id].text, createdAt: val[id].createdAt || 0 }));
    renderSuggestions();
    renderElements();
  };
  _dbBingoSuggestions.child(scopeId).on('value', _bingoSuggestionsHandler);
}

function _bingoSortedSuggestions(searchText) {
  return _bingoSuggestions
    .filter(sg => !searchText || _searchNorm(sg.text).includes(searchText))
    .sort((a, b) => a.text.localeCompare(b.text, 'fr', { sensitivity: 'base' }));
}

// Une mise à jour distante reconstruit la liste : on la saute si l'utilisateur est en train d'y
// renommer une suggestion (sinon sa saisie disparaîtrait) — le commit re-rend la liste ensuite.
function _suggestionEditingIn(list) {
  const a = document.activeElement;
  return !!(list && a && a.tagName === 'TEXTAREA' && list.contains(a));
}

function addSuggestion() {
  const input = document.getElementById('new-suggestion-input');
  if (_addSuggestionText(input.value.trim())) {
    input.value = '';
    renderSuggestions(); // le champ sert aussi de recherche : réafficher la liste non filtrée
  }
}

// Partagé par le panneau Suggestions et l'onglet Suggestions du panneau Cases (cf addElement).
// Renvoie false si rien n'a été ajouté (champ vide, pas de saison, doublon).
function _addSuggestionText(text) {
  if (!text || !_bingoSuggestionsScopeId) return false;
  // Doublon (insensible casse/espaces) : rien n'est ajouté, la recherche affiche déjà l'existante.
  const key = text.toLowerCase();
  if (_bingoSuggestions.some(sg => sg.text.trim().toLowerCase() === key)) return false;
  _dbBingoSuggestions.child(_bingoSuggestionsScopeId).child(uid())
    .set(sanitizeForFirebase({ text, createdAt: Date.now() }))
    .catch(e => console.warn('Suggestion add error:', e));
  return true;
}

function _renameSuggestion(id, text) {
  if (!_bingoSuggestionsScopeId) return;
  _dbBingoSuggestions.child(_bingoSuggestionsScopeId).child(id)
    .update(sanitizeForFirebase({ text }))
    .catch(e => console.warn('Suggestion rename error:', e));
}

function _deleteSuggestion(id) {
  if (!_bingoSuggestionsScopeId) return;
  _dbBingoSuggestions.child(_bingoSuggestionsScopeId).child(id).remove()
    .catch(e => console.warn('Suggestion delete error:', e));
}
// Plusieurs idées d'un coup (cases cochées du panneau Cases) : une seule écriture.
function _deleteSuggestions(ids) {
  if (!_bingoSuggestionsScopeId || !ids.length) return;
  const upd = {};
  ids.forEach(id => { upd[id] = null; });
  _dbBingoSuggestions.child(_bingoSuggestionsScopeId).update(upd)
    .catch(e => console.warn('Suggestions delete error:', e));
}

// inCasesPanel : onglet Idées du panneau Cases (case à cocher, pas de menu) ; sinon panneau Idées
// (croix de suppression, comme les cases d'un preset). Dans les deux cas, clic gauche = renommer.
function _buildSuggestionItem(sg, inCasesPanel) {
  const li = document.createElement('li');
  li.className = 'element-item';
  li.dataset.id = sg.id;

  const span = document.createElement('span');
  span.className = 'element-text';
  span.textContent = sg.text;
  span.style.cursor = 'text';
  li.appendChild(span);

  // Onglet Idées du panneau Cases : plus de menu ⋮ ni de clic droit (retirés sur demande), tout passe
  // par les cases cochées (Activer/Archiver/Supprimer). Panneau Idées : croix de suppression.
  if (!inCasesPanel) {
    const btn = document.createElement('button');
    btn.className = 'elem-menu-btn';
    btn.innerHTML = '<i data-lucide="x"></i>';
    btn.addEventListener('click', e => {
      e.stopPropagation();
      _deleteSuggestion(sg.id);
    });
    li.appendChild(btn);
  }

  li.addEventListener('click', e => {
    e.stopPropagation();
    if (span.isConnected) _startEditSuggestion(sg, span, e);
  });
  if (inCasesPanel) _addCasesSelCheck(li, sg.id);
  return li;
}

// Même édition inline que startEditElement() (textarea à la place du texte, Entrée valide, Échap annule).
function _startEditSuggestion(sg, span, clickEvent) {
  const textarea = document.createElement('textarea');
  textarea.className = 'element-edit-input';
  textarea.textContent = sg.text;
  textarea.maxLength = 80;

  const commit = () => {
    const newText = textarea.value.trim();
    if (newText && newText !== sg.text) _renameSuggestion(sg.id, newText);
    renderSuggestions();
    renderElements();
  };

  textarea.addEventListener('blur', commit);
  textarea.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); textarea.blur(); }
    if (e.key === 'Escape') { textarea.value = sg.text; textarea.blur(); }
  });
  textarea.addEventListener('click', e => e.stopPropagation());

  const autoResize = () => {
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
  };
  textarea.addEventListener('input', autoResize);

  // Curseur exactement au caractère cliqué (cf startEditElement).
  const caret = clickEvent ? _tlCaretOffsetFromClick(span, clickEvent.clientX, clickEvent.clientY) : null;
  span.replaceWith(textarea);
  textarea.focus();
  autoResize();

  if (clickEvent) {
    const position = caret !== null ? caret : textarea.value.length;
    textarea.setSelectionRange(position, position);
  } else {
    textarea.select();
  }
}

function renderSuggestions() {
  const scope = _bingoSuggestionsScopeId ? findFolderById(state.folders, _bingoSuggestionsScopeId) : null;
  const nameEl = document.getElementById('suggestions-panel-folder-name');
  if (nameEl) nameEl.textContent = scope ? `(${scope.name})` : '';
  // Compteur du bouton principal : nombre total (sans filtre de recherche), même panneau fermé.
  const countEl = document.getElementById('bingo-suggestions-count');
  if (countEl) countEl.textContent = scope ? ` (${_bingoSuggestions.length})` : '';
  _fitBingoLeftColButtons(); // le compteur change la largeur du bouton Idées
  const panel = document.getElementById('suggestions-panel');
  const list = document.getElementById('suggestions-list');
  if (!panel || !list || !panel.classList.contains('open')) return;
  if (_suggestionEditingIn(list)) return;
  const searchText = _searchNorm(document.getElementById('new-suggestion-input').value.trim());
  list.innerHTML = '';
  _bingoSortedSuggestions(searchText).forEach(sg => list.appendChild(_buildSuggestionItem(sg, false)));
  if (window.lucide) lucide.createIcons({ root: list });
}

// Ouvrir/fermer change la largeur laissée aux grilles (transition 0.22s de .cases-sidebar) :
// recalcul de leur taille une fois la transition finie (nécessaire en plein écran, où les grilles
// ont une taille fixée en px).
function openSuggestionsPanel() {
  closeCasesPanel();
  const panel = document.getElementById('suggestions-panel');
  panel.classList.add('open');
  renderSuggestions();
  _adjustSidebarMaxHeight(panel);
  setTimeout(_adjustBingoGridSizes, 240);
}
function closeSuggestionsPanel() {
  const panel = document.getElementById('suggestions-panel');
  if (!panel || !panel.classList.contains('open')) return;
  panel.classList.remove('open');
  setTimeout(_adjustBingoGridSizes, 240);
}
document.getElementById('btn-bingo-suggestions').addEventListener('click', () => {
  // Mode Création : onglet Suggestions du panneau Cases plutôt que le panneau Suggestions séparé.
  if (_bingoCreationOpen) {
    openCasesPanel();
    document.querySelector('.tab-btn[data-tab="suggestions"]')?.click();
    return;
  }
  const panel = document.getElementById('suggestions-panel');
  if (panel.classList.contains('open')) closeSuggestionsPanel();
  else openSuggestionsPanel();
});
document.getElementById('suggestions-panel-close').addEventListener('click', closeSuggestionsPanel);
document.getElementById('btn-add-suggestion').addEventListener('click', addSuggestion);
document.getElementById('new-suggestion-input').addEventListener('keydown', e => { if (e.key === 'Enter') addSuggestion(); });
document.getElementById('new-suggestion-input').addEventListener('input', renderSuggestions);

// ── Statistiques des cases (winrate sur la saison) ──
// Un "épisode" = tout dossier possédant au moins une grille non archivée (un dossier archivé compte
// aussi : l'archivage d'un dossier n'est qu'un état d'affichage, cf archiveFolder).
// Pour chaque case (regroupée par texte normalisé) : n = nb d'épisodes où elle est active
// (présente et non archivée dans cet épisode), m = nb d'épisodes où elle est cochée dans
// au moins une grille non archivée de cet épisode.
function _collectEpisodeFolders(folder) {
  const episodes = [];
  (folder.folders || []).forEach(sub => {
    if ((sub.grids || []).some(g => !g.archived)) episodes.push(sub);
    episodes.push(..._collectEpisodeFolders(sub));
  });
  return episodes;
}

function computeBingoStats(episodes) {
  const stats = new Map(); // key texte normalisé → { text, n, m }

  episodes.forEach(ep => {
    const archivedIds = new Set(ep.archivedElementIds || []);
    const checkedIds = new Set();
    (ep.grids || []).forEach(g => {
      if (g.archived) return;
      (g.grid || []).forEach(c => {
        if (c && c.checked && c.elementId) checkedIds.add(c.elementId);
      });
    });
    (ep.elements || []).forEach(el => {
      if (archivedIds.has(el.id)) return;
      const key = el.text.trim().toLowerCase();
      if (!stats.has(key)) stats.set(key, { text: el.text, n: 0, m: 0 });
      const entry = stats.get(key);
      entry.n++;
      if (checkedIds.has(el.id)) entry.m++;
    });
  });

  return Array.from(stats.values())
    .map(e => ({ ...e, pct: e.n > 0 ? Math.round((e.m / e.n) * 100) : 0 }))
    .sort((a, b) => b.pct - a.pct || b.n - a.n || a.text.localeCompare(b.text));
}

// Un dossier est un "bingo" si son champ type l'indique explicitement (fixé à la création,
// jamais modifié ensuite — cf createFolder/confirmNewTheme). Le repli sur grids.length ne sert
// que de filet de sécurité pour un folder qui n'aurait pas encore reçu son type (ne devrait plus
// arriver après le backfill de migrateState / du chargement de l'index).
function _isFolderBingo(folder) {
  if (!folder) return false;
  if (folder.type) return folder.type === 'bingo';
  return !!(folder.grids && folder.grids.length > 0);
}

// Périmètre des stats pour un dossier donné : si c'est un bingo (a des grilles), le
// périmètre est son parent direct (la "saison" la plus proche) — ex: KL > S1 > E4 → S1.
// Sinon (dossier conteneur, ex: S1 lui-même), le périmètre est le dossier lui-même,
// ses enfants servant d'épisodes. Si un bingo est déjà à la racine (pas de parent),
// il sert lui-même de périmètre.
function _findStatsScopeFolder(folder) {
  if (!folder) return null;
  if (!_isFolderBingo(folder)) return folder;
  return findParentFolder(state.folders, folder.id) || folder;
}

let _bingoStatsScope = null;       // dossier périmètre courant (la "saison")
let _bingoStatsAllEpisodes = [];   // tous les épisodes de ce périmètre
let _bingoStatsSelectedIds = null; // Set des épisodes inclus (null = pas encore initialisé)

function renderBingoStatsModal(folder) {
  const root = _findStatsScopeFolder(folder || activeFolder());
  const list = document.getElementById('bingo-stats-list');
  const nameEl = document.getElementById('bingo-stats-folder-name');
  if (!root || !list) return;
  nameEl.textContent = getFolderPath(state.folders, root.id).map(f => f.name).join(' \\ ') || root.name;

  _bingoStatsScope = root;
  _bingoStatsAllEpisodes = _collectEpisodeFolders(root);
  // Par défaut, seuls les épisodes ayant au moins une case validée (grille non archivée) sont inclus
  const _hasCheckedCell = ep => (ep.grids || []).some(g =>
    !g.archived && (g.grid || []).some(c => c && c.checked));
  _bingoStatsSelectedIds = new Set(_bingoStatsAllEpisodes.filter(_hasCheckedCell).map(ep => ep.id));

  _renderBingoStatsRows();
}

function _renderBingoStatsRows() {
  const list = document.getElementById('bingo-stats-list');
  if (!list) return;
  const included = _bingoStatsAllEpisodes.filter(ep => _bingoStatsSelectedIds.has(ep.id));
  const rows = computeBingoStats(included);
  list.innerHTML = '';
  if (rows.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'color:var(--text-muted);font-size:0.85rem;';
    empty.textContent = 'Aucune case trouvée pour les épisodes sélectionnés.';
    list.appendChild(empty);
    return;
  }
  rows.forEach(r => {
    const row = document.createElement('div');
    row.className = 'modal-item-row';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = r.text;
    const statSpan = document.createElement('span');
    statSpan.className = 'tl-shrink-0';
    statSpan.textContent = `${r.m}/${r.n} (${r.pct}%)`;
    row.appendChild(nameSpan);
    row.appendChild(statSpan);
    list.appendChild(row);
  });
}

// async : accessible depuis le menu contextuel d'un dossier hors contexte actif (pas seulement le
// bouton de la page Bingo, toujours sur le dossier actif déjà chargé) — computeBingoStats a besoin
// de elements[]/grids[].grid (lourd) de tout le périmètre stats, pas seulement de l'index.
async function openBingoStatsModal(folder) {
  const target = folder || activeFolder();
  if (target) await _bingoEnsureSeasonLoaded(target.id);
  // Re-résoudre après l'await : un snapshot bingo/index distant reçu pendant l'attente peut avoir
  // fait remplacer les objets dossier de state.folders par _mergeLight (Object.assign sur de
  // nouvelles instances) — target serait alors une référence détachée (nom/archived périmés).
  const targetNow = target ? (findFolderById(state.folders, target.id) || target) : target;
  renderBingoStatsModal(targetNow);
  document.getElementById('modal-bingo-stats').classList.remove('hidden');
}
function closeBingoStatsModal() {
  document.getElementById('modal-bingo-stats').classList.add('hidden');
  _bingoStatsFolderMenu?.classList.add('hidden');
}

// ── Menu "Emplacement" de la modale Stats : même navigation que le menu Chemin (tri, fil d'Ariane
// "Racine \ …", contenu du dossier ouvert), dossiers conteneurs seulement (pas les bingos), archivés
// compris (grisés). Clic sur un dossier = l'ouvrir dans le menu ET afficher ses stats (menu ouvert).
const _bingoStatsFolderMenu = document.getElementById('bingo-stats-folder-menu');
const _btnBingoStatsFolder = document.getElementById('btn-bingo-stats-folder');
let _bingoStatsFolderNavId = null;
let _bingoStatsLoadToken = 0;

async function _bingoStatsSelectFolder(id) {
  const token = ++_bingoStatsLoadToken;
  await _bingoEnsureSeasonLoaded(id);
  if (token !== _bingoStatsLoadToken) return; // un autre dossier a été choisi entre-temps
  const folder = findFolderById(state.folders, id);
  if (folder) renderBingoStatsModal(folder);
}

function _renderBingoStatsFolderMenuRows(menu, resetNav) {
  menu.querySelectorAll('.tl-path-menu-row, .menu-breadcrumb').forEach(el => el.remove());
  const sortMode = _ensurePathMenuSortBtn(menu, 'bingoStatsFolderSortMode', () => _renderBingoStatsFolderMenuRows(menu));
  const scopeId = _bingoStatsScope ? _bingoStatsScope.id : null;
  // À l'ouverture : le menu s'ouvre sur le dossier dont les stats sont affichées.
  if (resetNav) {
    const scope = scopeId ? findFolderById(state.folders, scopeId) : null;
    _bingoStatsFolderNavId = scope && !_isFolderBingo(scope) ? scope.id : null;
  }
  const navFolder = _bingoStatsFolderNavId ? findFolderById(state.folders, _bingoStatsFolderNavId) : null;
  if (!navFolder) _bingoStatsFolderNavId = null;

  // Ouvrir un dossier : dans le menu ET dans la modale. Racine (null) : seulement dans le menu.
  const openFolder = id => {
    _bingoStatsFolderNavId = id;
    if (id && id !== scopeId) _bingoStatsSelectFolder(id);
    _renderBingoStatsFolderMenuRows(menu);
  };
  menu.querySelector('.path-menu-sort').after(_menuBreadcrumbEl(navFolder ? getFolderPath(state.folders, navFolder.id) : [], openFolder));

  const items = _sortFoldersList(((navFolder ? navFolder.folders : state.folders) || []).filter(f => !_isFolderBingo(f)), sortMode);
  items.forEach(folder => {
    const row = document.createElement('div');
    row.className = 'tl-path-menu-row' + (folder.id === scopeId ? ' active' : '') + (folder.archived ? ' is-archived' : '');
    const icon = document.createElement('span');
    icon.className = 'tl-path-menu-icon';
    icon.innerHTML = '<i data-lucide="folder"></i>';
    const name = document.createElement('span');
    name.className = 'tl-path-menu-name';
    name.textContent = folder.name;
    row.appendChild(icon);
    row.appendChild(name);
    row.addEventListener('click', () => openFolder(folder.id));
    menu.appendChild(row);
  });

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tl-path-menu-row';
    empty.style.cssText = 'opacity:0.6;cursor:default;';
    empty.textContent = 'Aucun dossier ici';
    menu.appendChild(empty);
  }
  if (window.lucide) lucide.createIcons({ root: menu });
}

if (_btnBingoStatsFolder && _bingoStatsFolderMenu) {
  _btnBingoStatsFolder.addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('bingo-stats-episodes-menu')?.classList.add('hidden');
    if (!_bingoStatsFolderMenu.classList.contains('hidden')) {
      _bingoStatsFolderMenu.classList.add('hidden');
      return;
    }
    _bingoStatsFolderMenu.classList.remove('hidden');
    _positionPathMenu(_bingoStatsFolderMenu, _btnBingoStatsFolder);
    _renderBingoStatsFolderMenuRows(_bingoStatsFolderMenu, true);
  });
  _bingoStatsFolderMenu.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', () => _bingoStatsFolderMenu.classList.add('hidden'));
}
document.getElementById('btn-bingo-stats').addEventListener('click', () => openBingoStatsModal());

// ── Menu déroulant "Épisodes" de la modale Stats : cocher/décocher les épisodes inclus. ──
const _btnBingoStatsEpisodes = document.getElementById('btn-bingo-stats-episodes');
if (_btnBingoStatsEpisodes) {
  _btnBingoStatsEpisodes.addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('bingo-stats-folder-menu')?.classList.add('hidden');
    _renderBingoStatsEpisodesMenu();
  });
}

function _renderBingoStatsEpisodesMenu() {
  const menu = document.getElementById('bingo-stats-episodes-menu');
  if (!menu) return;
  menu.innerHTML = '';
  menu.classList.remove('hidden');
  positionCtxMenu(menu, null, _btnBingoStatsEpisodes);

  const closeMenu = () => menu.classList.add('hidden');
  setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
  menu.addEventListener('click', e => e.stopPropagation());

  _bingoStatsAllEpisodes.forEach(ep => {
    const isSelected = _bingoStatsSelectedIds.has(ep.id);
    const item = document.createElement('div');
    item.className = 'grid-tab tl-dropdown-item' + (isSelected ? ' active' : '');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = isSelected;
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) _bingoStatsSelectedIds.add(ep.id);
      else _bingoStatsSelectedIds.delete(ep.id);
      item.classList.toggle('active', cb.checked);
      _renderBingoStatsRows();
    });
    item.appendChild(cb);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'grid-tab-name';
    nameSpan.textContent = ep.name;
    nameSpan.addEventListener('click', () => cb.click());
    item.appendChild(nameSpan);

    menu.appendChild(item);
  });

  if (window.lucide) lucide.createIcons({ root: menu });
}

// ── Modal "Grilles" (bouton Grilles du panneau Création) : liste des grilles du bingo — cocher/
// décocher pour afficher, étoile favorite, clic sur le nom = renommer, croix rouge = supprimer (avec
// confirmation inline) — et, en dessous, le formulaire de nouvelle grille (cf openNewGridModal). ──
document.getElementById('btn-grids-dropdown')?.addEventListener('click', () => openNewGridModal());

function _renderGridsModalList() {
  const menu = document.getElementById('grids-modal-list');
  if (!menu) return;
  const s = activeSubtheme();
  menu.innerHTML = '';

  if (!s) { if (window.lucide) lucide.createIcons({ root: menu }); return; }
  const activeGrids = s.grids.filter(g => !g.archived);
  _selectedGridIds = _selectedGridIds.filter(id => activeGrids.some(x => x.id === id)).slice(0, MAX_VISIBLE_GRIDS);
  const selectionFull = _selectedGridIds.length >= MAX_VISIBLE_GRIDS;

  activeGrids.forEach(g => {
    const isSelected = _selectedGridIds.includes(g.id);
    const item = document.createElement('div');
    item.className = 'grid-tab tl-dropdown-item' + (isSelected ? ' active' : '');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = isSelected;
    cb.disabled = !isSelected && selectionFull;
    cb.title = isSelected ? 'Masquer cette grille'
      : (cb.disabled ? `${MAX_VISIBLE_GRIDS} grilles maximum affichées` : 'Afficher cette grille');
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      const sNow = activeSubtheme();
      if (!sNow) return;
      if (cb.checked) {
        _selectedGridIds.push(g.id);
        sNow.activeGridId = g.id;
      } else {
        _selectedGridIds = _selectedGridIds.filter(id => id !== g.id);
        if (sNow.activeGridId === g.id) {
          sNow.activeGridId = _selectedGridIds.length > 0 ? _selectedGridIds[0] : null;
        }
      }
      saveLocalSelectedGrids(_selectedGridIds);
      // Limite d'affichage atteinte (ou libérée) : (dés)activer les cases non cochées du menu ouvert
      const fullNow = _selectedGridIds.length >= MAX_VISIBLE_GRIDS;
      menu.querySelectorAll('.grid-tab > input[type="checkbox"]').forEach(other => {
        if (other.checked) return;
        other.disabled = fullNow;
        other.title = fullNow ? `${MAX_VISIBLE_GRIDS} grilles maximum affichées` : 'Afficher cette grille';
      });
      _bingoSaveFolder(sNow.id);
      renderGridsList();
      renderGrid();
    });
    item.appendChild(cb);

    // Clic sur le nom : renommer sur place (Entrée/clic ailleurs valide, Échap annule).
    const nameSpan = document.createElement('span');
    nameSpan.className = 'grid-tab-name';
    nameSpan.textContent = g.name;
    nameSpan.addEventListener('click', e => {
      e.stopPropagation();
      // Position du curseur = caractère cliqué (mesurée sur le texte avant de le remplacer par le champ).
      let caret = g.name.length;
      const pos = document.caretPositionFromPoint ? document.caretPositionFromPoint(e.clientX, e.clientY) : null;
      const rng = !pos && document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (pos && nameSpan.contains(pos.offsetNode)) caret = pos.offset;
      else if (rng && nameSpan.contains(rng.startContainer)) caret = rng.startOffset;
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'grid-tab-rename-input';
      input.maxLength = 40;
      input.value = g.name;
      // Exactement la place du nom (largeur ET hauteur) : la ligne ne change pas de taille en renommant.
      const r = nameSpan.getBoundingClientRect();
      input.style.width = r.width + 'px';
      input.style.height = r.height + 'px';
      let done = false;
      const finish = commit => {
        if (done) return;
        done = true;
        const v = input.value.trim();
        if (commit && v && v !== g.name) renameGrid(g.id, v); // re-rend la liste (renderGridsList)
        else _renderGridsModalList();
      };
      input.addEventListener('click', ev => ev.stopPropagation());
      input.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      nameSpan.replaceWith(input);
      input.focus();
      input.setSelectionRange(caret, caret);
    });
    item.appendChild(nameSpan);

    const isMain = getMainGridId(s.id) === g.id;
    const mainBtn = document.createElement('button');
    mainBtn.className = 'grid-tab-main-btn' + (isMain ? ' active' : '');
    mainBtn.innerHTML = '<i data-lucide="star"></i>';
    mainBtn.title = isMain ? 'Retirer comme grille principale' : 'Définir comme grille principale';
    mainBtn.addEventListener('click', e => {
      e.stopPropagation();
      const sNow = activeSubtheme();
      if (!sNow) return;
      setMainGridId(sNow.id, (getMainGridId(sNow.id) === g.id) ? _MAIN_GRID_NONE : g.id);
      _renderGridsModalList();
      renderGrid();
    });
    item.appendChild(mainBtn);

    // Petite croix rouge (remplace le menu ⋮) : supprimer la grille (→ corbeille, cf deleteGrid),
    // après une confirmation inline sous la ligne (jamais de modal empilé sur le modal Grilles).
    const delBtn = document.createElement('button');
    delBtn.className = 'grid-tab-del-btn';
    delBtn.innerHTML = '<i data-lucide="x"></i>';
    delBtn.addEventListener('click', e => {
      e.stopPropagation();
      const already = item.nextElementSibling?.classList.contains('grids-modal-del-confirm');
      menu.querySelectorAll('.grids-modal-del-confirm').forEach(x => x.remove());
      if (already) return; // 2e clic sur la croix : referme la confirmation
      const conf = document.createElement('div');
      conf.className = 'grids-modal-del-confirm';
      const txt = document.createElement('span');
      txt.textContent = `Supprimer « ${g.name} » ?`;
      const yes = document.createElement('button');
      yes.className = 'btn-action btn-danger-action';
      yes.textContent = 'Oui';
      yes.addEventListener('click', ev => { ev.stopPropagation(); conf.remove(); deleteGrid(g.id); });
      const no = document.createElement('button');
      no.className = 'btn-action btn-secondary';
      no.textContent = 'Non';
      no.addEventListener('click', ev => { ev.stopPropagation(); conf.remove(); });
      conf.append(txt, yes, no);
      item.insertAdjacentElement('afterend', conf);
    });
    item.appendChild(delBtn);

    menu.appendChild(item);
  });

  if (window.lucide) lucide.createIcons({ root: menu });
}


// Ajoute un texte à un preset s'il n'y est pas déjà (insensible à la casse) — sans sauvegarder.
function _pushTextToElementPreset(preset, text) {
  if (!Array.isArray(preset.elements)) preset.elements = [];
  if (preset.elements.some(t => t.trim().toLowerCase() === text.trim().toLowerCase())) return;
  const dates = preset.elements.map((t, i) => (preset.elementDates && preset.elementDates[i]) || 0);
  preset.elements.push(text);
  dates.push(Date.now());
  preset.elementDates = dates;
  _touchElementPreset(preset);
}

// Positionnement dédié au menu "Chemin" (Bingo + Tier List) : contrairement à positionCtxMenu
// (utilisé par les menus contextuels classiques), le haut ne doit JAMAIS être réajusté selon la
// hauteur du contenu — sinon il se décale selon le nombre de dossiers actuellement dépliés dans
// le chemin actif, ce qui a été signalé comme gênant. Le débordement bas est géré uniquement par
// un scroll interne (cf max-height/overflow-y sur #path-dropdown-menu / .tl-path-menu en CSS).
function _positionPathMenu(menu, anchorEl) {
  const aRect = anchorEl.getBoundingClientRect();
  menu.style.left = (aRect.right + 4) + 'px';
  menu.style.top  = aRect.top + 'px';
  menu.style.maxHeight = (window.innerHeight - aRect.top - 16) + 'px';
  requestAnimationFrame(() => {
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) menu.style.left = (aRect.left - rect.width - 4) + 'px';
  });
}

// Menu ouvert SOUS un gros bouton de la rangée du haut (Chemin/Liste/soirée en cours Tier List), aligné
// sur son bord gauche, comme le gros Chemin Bingo. Haut fixe, scroll interne si le menu est trop long.
// Appelé après _tlMakeCtxMenu : son repositionnement (rAF) passe avant celui-ci, qui a donc le dernier mot.
function _positionMenuBelow(menu, anchorEl) {
  const aRect = anchorEl.getBoundingClientRect();
  menu.style.left = aRect.left + 'px';
  menu.style.top = (aRect.bottom + 4) + 'px';
  menu.style.maxHeight = (window.innerHeight - aRect.bottom - 16) + 'px';
  menu.style.overflowY = 'auto';
  requestAnimationFrame(() => {
    menu.style.left = aRect.left + 'px';
    menu.style.top = (aRect.bottom + 4) + 'px';
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) menu.style.left = Math.max(8, window.innerWidth - 8 - rect.width) + 'px';
  });
}

function positionCtxMenu(menu, e, anchorEl) {
  if (anchorEl) {
    // getBoundingClientRect() retourne des coords viewport → compatible position:fixed directement
    const aRect = anchorEl.getBoundingClientRect();
    menu.style.left = (aRect.right + 4) + 'px';
    menu.style.top  = aRect.top + 'px';
    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      if (rect.right  > window.innerWidth  - 8) menu.style.left = (aRect.left - rect.width - 4) + 'px';
      if (rect.bottom > window.innerHeight - 8)  menu.style.top  = (aRect.bottom - rect.height) + 'px';
    });
  } else {
    // clientX/Y = coords viewport → compatible position:fixed
    menu.style.left = e.clientX + 'px';
    menu.style.top  = e.clientY + 'px';
    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      if (rect.right  > window.innerWidth  - 8) menu.style.left = (e.clientX - rect.width) + 'px';
      if (rect.bottom > window.innerHeight - 8)  menu.style.top  = (e.clientY - rect.height) + 'px';
    });
  }
}

function generateAllVisibleGrids() {
  const t = activeTheme();
  const s = activeSubtheme();
  if (!t || _bingoEditLocked() || !s) return;
  const grids = getVisibleGrids();
  if (grids.length === 0) return;
  const n = activeGrid()?.gridSize || 4;
  const cellCount = n * n;
  const sArchivedIds = (s && s.archivedElementIds) ? s.archivedElementIds : [];
  const active = (s.elements || []).filter(e => !sArchivedIds.includes(e.id));

  if (active.length < cellCount) {
    gridError.innerHTML = `<i data-lucide="triangle-alert"></i> Il faut au moins ${cellCount} éléments actifs pour générer une grille ${n}×${n} (${active.length}/${cellCount}).`;
    if (window.lucide) lucide.createIcons({ root: gridError });
    gridError.classList.remove('hidden');
    return;
  }
  gridError.classList.add('hidden');
  grids.forEach(gx => generateOneGrid(t, gx, false));
  _bingoSaveFolder(s.id);
  if (!_bingoRebuildGridCells(grids.map(gx => gx.id))) renderGrid();
}

function generateEmptyCellsVisibleGrids() {
  const t = activeTheme();
  const s = activeSubtheme();
  if (!t || _bingoEditLocked() || !s) return;
  const grids = getVisibleGrids();
  if (grids.length === 0) return;

  gridError.classList.add('hidden');
  grids.forEach(gx => generateOneGrid(t, gx, true));
  _bingoSaveFolder(s.id);
  if (!_bingoRebuildGridCells(grids.map(gx => gx.id))) renderGrid();
}

function generateSingleGrid(gridId, emptyOnly) {
  const tNow = activeTheme();
  const sNow = activeSubtheme();
  if (!tNow || _bingoEditLocked() || !sNow) return;
  const gNow = sNow.grids.find(x => x.id === gridId);
  if (!gNow) return;
  const ok = generateOneGrid(tNow, gNow, emptyOnly);
  if (!ok) {
    const n = gNow.gridSize;
    const cellCount = n * n;
    const usedIds = new Set();
    const deletedIds = new Set();
    for (let i = 0; i < cellCount; i++) {
      if (gNow.grid[i] && gNow.grid[i].elementId) {
        const elemExists = (sNow.elements || []).some(el => el.id === gNow.grid[i].elementId);
        if (elemExists) usedIds.add(gNow.grid[i].elementId);
        else deletedIds.add(gNow.grid[i].elementId);
      }
    }
    const sArchivedIds = (sNow && sNow.archivedElementIds) ? sNow.archivedElementIds : [];
    const activeElemCount = (sNow.elements || []).filter(e => !sArchivedIds.includes(e.id)).length;
    let msg;
    if (emptyOnly) {
      const emptyCount = gNow.grid.slice(0, cellCount).filter(c => !c || !c.elementId).length;
      const availableCount = activeElemCount - usedIds.size;
      msg = `<i data-lucide="triangle-alert"></i> Impossible de remplir. Cases vides : ${emptyCount}, éléments disponibles : ${availableCount}.`;
      if (deletedIds.size > 0) msg += ` (${deletedIds.size} éléments sur la grille ont été supprimés)`;
    } else {
      msg = `<i data-lucide="triangle-alert"></i> Pas assez d'éléments actifs pour générer une grille ${n}×${n}.`;
    }
    gridError.innerHTML = msg;
    if (window.lucide) lucide.createIcons({ root: gridError });
    gridError.classList.remove('hidden');
    return;
  }
  gridError.classList.add('hidden');
  _bingoSaveFolder(sNow.id);
  if (!_bingoRebuildGridCells([gNow.id])) renderGrid();
}

// Modale de choix "Générer" (globale ou par grille) : toutes les cases ou seulement les vides
const modalGenerateChoice = document.getElementById('modal-generate-choice');
let _generateChoiceTargetGridId = null; // null = grilles affichées (global), sinon id d'une grille précise
function openGenerateChoiceModal(gridId) {
  _generateChoiceTargetGridId = gridId || null;
  modalGenerateChoice.classList.remove('hidden');
}
function closeGenerateChoiceModal() {
  modalGenerateChoice.classList.add('hidden');
}
btnGenerate.addEventListener('click', () => openGenerateChoiceModal(null));
document.getElementById('btn-generate-choice-all').addEventListener('click', () => {
  const targetGridId = _generateChoiceTargetGridId;
  closeGenerateChoiceModal();
  if (targetGridId) generateSingleGrid(targetGridId, false);
  else generateAllVisibleGrids();
});
document.getElementById('btn-generate-choice-empty').addEventListener('click', () => {
  const targetGridId = _generateChoiceTargetGridId;
  closeGenerateChoiceModal();
  if (targetGridId) generateSingleGrid(targetGridId, true);
  else generateEmptyCellsVisibleGrids();
});

// Indique si au moins une grille affichée peut être remplie via "cases vides"
function canFillEmptyCellsVisibleGrids() {
  const t = activeTheme();
  const s = activeSubtheme();
  if (!t || _bingoEditLocked() || !s) return false;

  const grids = getVisibleGrids();
  if (grids.length === 0) return false;

  const sArchivedIds = (s && s.archivedElementIds) ? s.archivedElementIds : [];
  const activeElem = (s.elements || []).filter(e => !sArchivedIds.includes(e.id));
  for (const g of grids) {
    const n = g.gridSize;
    const cellCount = n * n;
    const usedIds = new Set();
    const emptyCount = g.grid.slice(0, cellCount).filter(c => !c || !c.elementId).length;

    if (emptyCount === 0) continue;

    for (let i = 0; i < cellCount; i++) {
      if (g.grid[i] && g.grid[i].elementId) {
        const elemExists = (s.elements || []).some(el => el.id === g.grid[i].elementId && !sArchivedIds.includes(el.id));
        if (elemExists) usedIds.add(g.grid[i].elementId);
      }
    }

    const availableCount = activeElem.length - usedIds.size;
    if (availableCount >= emptyCount) return true;
  }
  return false;
}


document.getElementById('btn-confirm-signout').addEventListener('click', () => {
  document.getElementById('modal-confirm-signout').classList.add('hidden');
  _auth.signOut();
});

// ──────────────────────────────────────────────
// Modal Préférences (Profil > Préférences) — chaque changement est enregistré immédiatement
// dans les prefs utilisateur, puis la grille est re-rendue.
// ──────────────────────────────────────────────
const modalPrefs        = document.getElementById('modal-prefs');
const prefsFavTitleInput = document.getElementById('prefs-fav-title-input');

function _refreshPrefsModal() {
  const chips = modalPrefs.querySelectorAll('.prefs-chip');
  const isPreset = [...chips].some(c => c.dataset.value === _localFavGridTitle);
  chips.forEach(c => c.classList.toggle('active', c.dataset.value === _localFavGridTitle));
  prefsFavTitleInput.value = isPreset ? '' : _localFavGridTitle;
}

function _setFavGridPrefs(patch) {
  if ('favGridTitle' in patch) _localFavGridTitle = patch.favGridTitle;
  saveUserPrefs(patch);
  _refreshPrefsModal();
  if (_firebaseReady) renderGrid();
}

// Titre saisi à la main : validé à Entrée, à la perte de focus et à la fermeture du modal.
function _commitFavTitleInput() {
  const val = prefsFavTitleInput.value.trim();
  if (!val || val === _localFavGridTitle) return;
  _setFavGridPrefs({ favGridTitle: val });
}

function openPrefsModal() {
  _refreshPrefsModal();
  document.getElementById('prefs-section-appstyle').classList.toggle('hidden', !isAdmin());
  modalPrefs.classList.remove('hidden');
}

function closePrefsModal() {
  _commitFavTitleInput();
  modalPrefs.classList.add('hidden');
}

modalPrefs.querySelectorAll('.prefs-chip').forEach(chip => {
  chip.addEventListener('click', () => _setFavGridPrefs({ favGridTitle: chip.dataset.value }));
});
prefsFavTitleInput.addEventListener('input', () => {
  // Pendant la saisie, aucune puce ne doit rester surlignée (le titre perso remplacera le preset)
  if (prefsFavTitleInput.value.trim()) modalPrefs.querySelectorAll('.prefs-chip').forEach(c => c.classList.remove('active'));
});
prefsFavTitleInput.addEventListener('change', _commitFavTitleInput);
prefsFavTitleInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { _commitFavTitleInput(); prefsFavTitleInput.blur(); }
  if (e.key === 'Escape') closePrefsModal();
});
// Bouton "Création" : ouvre/ferme le panneau Création à gauche (#creation-panel : Grilles, Taille,
// Générer) et le panneau Cases à droite. Grisé par défaut, bleu clair tant qu'au moins une grille
// affichée a encore une case vide (génération à faire ou incomplète).
// Impossible de quitter Création tant qu'une grille affichée a une case vide : bouton grisé et désactivé.
function _bingoVisibleGridsNeedGenerate() {
  return getVisibleGrids().some(gx => gx.grid.slice(0, gx.gridSize * gx.gridSize).some(c => !c || !c.elementId));
}
function updateCreationButton() {
  const btn = document.getElementById('btn-bingo-creation');
  if (!btn) return;
  const needsGenerate = _bingoVisibleGridsNeedGenerate();
  btn.classList.toggle('btn-creation-needed', needsGenerate);
  const blocked = _bingoCreationOpen && needsGenerate;
  btn.disabled = blocked;
  btn.title = blocked
    ? 'Génère toutes les grilles affichées pour pouvoir quitter le mode création'
    : 'Afficher/masquer les outils de création des grilles et le panneau Cases';
}
// Ouvre/ferme "Création" — rend aussi les grilles modifiables ou non (cf _bingoEditLocked), d'où le
// re-rendu des grilles et des cases (drag & drop, titre, clic droit dépendent de cet état).
// render=false : l'appelant re-rend lui-même juste après (ex. switchFolder).
function _setBingoCreationOpen(open, render = true) {
  if (_bingoCreationOpen === open) return;
  const creationPanel = document.getElementById('creation-panel');
  if (!creationPanel) return;
  _bingoCreationOpen = open;
  creationPanel.classList.toggle('open', open);
  const btnCreation = document.getElementById('btn-bingo-creation');
  if (btnCreation) {
    // aria-expanded="true" = mise en évidence bleu clair (cf CSS, même style que .btn-creation-needed)
    btnCreation.setAttribute('aria-expanded', open ? 'true' : 'false');
    btnCreation.innerHTML = `<i data-lucide="pickaxe"></i> ${open ? 'Quitter' : 'Création'}`;
    if (window.lucide) lucide.createIcons({ root: btnCreation });
    _fitBingoLeftColButtons();
  }
  // Le panneau Cases s'ouvre et se ferme avec Création.
  if (open) openCasesPanel();
  else closeCasesPanel();
  // Les deux panneaux changent la largeur laissée aux grilles (transition 0.22s de .cases-sidebar) :
  // recalcul une fois la transition finie (aussi quand l'appelant re-rend lui-même, render=false).
  setTimeout(_adjustBingoGridSizes, 240);
  if (!render) return;
  renderGrid();
  renderElements();
}
document.getElementById('btn-bingo-creation')?.addEventListener('click', () => {
  if (_bingoCreationOpen && _bingoVisibleGridsNeedGenerate()) return; // cf updateCreationButton
  _setBingoCreationOpen(!_bingoCreationOpen);
});

// Confirmation "Vider la case" (clic droit sur une case, cf openClearCellConfirm).
document.getElementById('btn-confirm-clear').addEventListener('click', () => {
  document.getElementById('modal-confirm-clear').classList.add('hidden');
  const cb = _clearCellCallback;
  _clearCellCallback = null;
  if (cb) cb();
});

function closeConfirmCurrentEventModal() {
  document.getElementById('modal-confirm-current-event').classList.add('hidden');
  _pendingCurrentEventFolderId = null;
  _pendingCurrentEventTierlistId = null;
}
document.getElementById('btn-confirm-current-event').addEventListener('click', () => {
  const folderId = _pendingCurrentEventFolderId;
  const tierlistId = _pendingCurrentEventTierlistId;
  closeConfirmCurrentEventModal();
  if (folderId) setCurrentEventFolder(folderId);
  else if (tierlistId) setCurrentEventTierlist(tierlistId);
});
// Modal confirmation suppression (envoi en corbeille) — partagée Bingo / Tier List.
let _pendingDeleteFn = null;
function confirmDelete(label, onConfirm) {
  _pendingDeleteFn = onConfirm;
  document.getElementById('modal-delete-msg').textContent = `Supprimer ${label} ? Envoi dans la corbeille (restauration possible depuis la corbeille).`;
  document.getElementById('modal-confirm-delete').classList.remove('hidden');
}
function closeConfirmDeleteModal() {
  document.getElementById('modal-confirm-delete').classList.add('hidden');
  _pendingDeleteFn = null;
}
document.getElementById('btn-confirm-delete').addEventListener('click', () => {
  const fn = _pendingDeleteFn;
  closeConfirmDeleteModal();
  if (fn) fn();
});

// Modal générique — remplace alert/confirm/prompt natifs (fenêtres Windows). Renvoie une Promise :
// uiAlert → undefined, uiConfirm → true/false, uiPrompt → texte saisi ou null.
// Clic hors de la fenêtre ou Échap = annuler (même convention que les autres modales).
// ⚠ Contrairement au natif, le code continue pendant que la modale est ouverte : après l'await,
// re-résoudre les objets d'état (tierlist, dossier) — un snapshot Firebase a pu les recréer.
let _uiDialogResolve = null;
let _uiDialogMode = null;
function _uiDialogOpen(mode, message, { title, okLabel, danger = false, defaultValue = '', placeholder = '' }) {
  if (_uiDialogResolve) _uiDialogClose(false); // une seule à la fois : la précédente est annulée
  _uiDialogMode = mode;
  document.getElementById('modal-dialog-title').textContent = title;
  const msgEl = document.getElementById('modal-dialog-msg');
  msgEl.textContent = message;
  msgEl.classList.toggle('hidden', !message);
  const input = document.getElementById('modal-dialog-input');
  input.classList.toggle('hidden', mode !== 'prompt');
  input.value = defaultValue;
  input.placeholder = placeholder;
  const okBtn = document.getElementById('btn-modal-dialog-ok');
  okBtn.textContent = okLabel;
  okBtn.classList.toggle('btn-danger-action', danger);
  document.getElementById('modal-dialog').classList.remove('hidden');
  setTimeout(() => { if (mode === 'prompt') { input.focus(); input.select(); } else okBtn.focus(); }, 50);
  return new Promise(resolve => { _uiDialogResolve = resolve; });
}
function _uiDialogClose(confirmed) {
  document.getElementById('modal-dialog').classList.add('hidden');
  const resolve = _uiDialogResolve;
  _uiDialogResolve = null;
  if (!resolve) return;
  if (_uiDialogMode === 'prompt') resolve(confirmed ? document.getElementById('modal-dialog-input').value : null);
  else if (_uiDialogMode === 'confirm') resolve(!!confirmed);
  else resolve();
}
function uiAlert(message, title = 'Information') {
  return _uiDialogOpen('alert', message, { title, okLabel: 'OK' });
}
function uiConfirm(message, { title = 'Confirmer', okLabel = 'Continuer', danger = false } = {}) {
  return _uiDialogOpen('confirm', message, { title, okLabel, danger });
}
function uiPrompt(title, { message = '', okLabel = 'OK', defaultValue = '', placeholder = '' } = {}) {
  return _uiDialogOpen('prompt', message, { title, okLabel, defaultValue, placeholder });
}
document.getElementById('btn-modal-dialog-ok').addEventListener('click', () => _uiDialogClose(true));
document.getElementById('modal-dialog').addEventListener('keydown', e => {
  e.stopPropagation(); // pas de raccourcis de la page (Ctrl+Z…) pendant la modale
  if (e.key === 'Enter') { e.preventDefault(); _uiDialogClose(true); }
  if (e.key === 'Escape') _uiDialogClose(false);
});

// Sélecteur de couleur maison — remplace <input type="color"> (qui ouvre la fenêtre Windows).
// Bouton "Autre" + pastille de la couleur courante, qui déplie un carré saturation/luminosité, une
// barre de teinte et un champ hexa. Se comporte comme l'input natif : propriété .value (#rrggbb,
// modifiable sans déclencher d'événement), 'input' pendant le réglage, 'change' au relâchement ou
// à la validation du code hexa.
function buildColorPicker(initial = '#e85b47') {
  const el = document.createElement('div');
  el.className = 'color-picker-field';
  el.innerHTML = '<button type="button" class="color-picker-toggle" title="Couleur personnalisée"><span>Autre</span><span class="color-picker-dot"></span></button>'
    + '<div class="color-picker hidden">'
    + '<div class="color-picker-sv"><div class="color-picker-sv-cursor"></div></div>'
    + '<input type="range" class="color-picker-hue" min="0" max="359" step="1" />'
    + '<input type="text" class="modal-text-input color-picker-hex" maxlength="7" spellcheck="false" />'
    + '</div>';
  const panel    = el.querySelector('.color-picker');
  const dot      = el.querySelector('.color-picker-dot');
  const sv       = el.querySelector('.color-picker-sv');
  const cursor   = el.querySelector('.color-picker-sv-cursor');
  const hueInput = el.querySelector('.color-picker-hue');
  const hexInput = el.querySelector('.color-picker-hex');
  let h = 0, s = 0, v = 0, hex = '#000000';

  const toHex = () => {
    const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  };
  // Lit un code hexa (#rrggbb) dans h/s/v ; garde la teinte courante pour un gris (teinte indéfinie).
  const fromHex = str => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(str).trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    v = max;
    s = max ? d / max : 0;
    if (d) h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
    hex = '#' + m[1].toLowerCase();
    return true;
  };
  const render = () => {
    sv.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${h}, 100%, 50%)`;
    cursor.style.left = (s * 100) + '%';
    cursor.style.top  = ((1 - v) * 100) + '%';
    cursor.style.background = hex;
    dot.style.background = hex;
    hueInput.value = Math.round(h);
    if (document.activeElement !== hexInput) hexInput.value = hex;
  };
  const emit = type => el.dispatchEvent(new Event(type));

  el.querySelector('.color-picker-toggle').addEventListener('click', () => panel.classList.toggle('hidden'));

  const pickSv = e => {
    const r = sv.getBoundingClientRect();
    s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    hex = toHex(); render(); emit('input');
  };
  sv.addEventListener('pointerdown', e => { e.preventDefault(); sv.setPointerCapture(e.pointerId); pickSv(e); });
  sv.addEventListener('pointermove', e => { if (sv.hasPointerCapture(e.pointerId)) pickSv(e); });
  sv.addEventListener('pointerup', e => { if (sv.hasPointerCapture(e.pointerId)) emit('change'); });

  // stopPropagation : les événements natifs des champs internes ne doivent pas remonter jusqu'aux
  // écouteurs posés sur le sélecteur (qui reçoivent déjà ceux émis par emit()).
  hueInput.addEventListener('input', e => { e.stopPropagation(); h = +hueInput.value; hex = toHex(); render(); emit('input'); });
  hueInput.addEventListener('change', e => { e.stopPropagation(); emit('change'); });
  hexInput.addEventListener('input', e => { e.stopPropagation(); if (fromHex(hexInput.value)) { render(); emit('input'); } });
  hexInput.addEventListener('change', e => { e.stopPropagation(); hexInput.value = hex; emit('change'); });
  hexInput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); hexInput.blur(); }
  });

  Object.defineProperty(el, 'value', {
    get: () => hex,
    set: val => { if (fromHex(val)) render(); },
  });
  el.close = () => panel.classList.add('hidden');
  el.value = initial;
  return el;
}
// Modal Grilles : liste des grilles (_renderGridsModalList) + formulaire de nouvelle grille. Reste
// ouvert après une création : la nouvelle grille apparaît dans la liste, le formulaire est remis à zéro.
const modalNewGrid       = document.getElementById('modal-grids');
const newGridNameInput   = document.getElementById('new-grid-name-input');
const btnConfirmNewGrid  = document.getElementById('btn-confirm-new-grid');

function _resetNewGridForm() {
  const s = activeSubtheme();
  if (!s) return;
  const count = s.grids.filter(g => !g.archived).length + 1;
  newGridNameInput.value = `Grille ${count}`;
  modalNewGrid.querySelectorAll('.grid-name-preset-check input').forEach(cb => { cb.checked = false; });
}

function openNewGridModal() {
  if (!activeSubtheme()) return;
  _resetNewGridForm();
  _renderGridsModalList();
  modalNewGrid.classList.remove('hidden');
  setTimeout(() => { newGridNameInput.focus(); newGridNameInput.select(); }, 50);
}

function closeNewGridModal() {
  modalNewGrid.classList.add('hidden');
}

function confirmNewGrid() {
  const checked = [...modalNewGrid.querySelectorAll('.grid-name-preset-check input:checked')].map(cb => cb.value);
  if (checked.length > 0) {
    checked.forEach(name => createGrid(name));
  } else {
    const name = newGridNameInput.value.trim();
    if (!name) return;
    createGrid(name);
  }
  _resetNewGridForm();
}

btnConfirmNewGrid.addEventListener('click', confirmNewGrid);
newGridNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') confirmNewGrid();
  if (e.key === 'Escape') closeNewGridModal();
});

btnNewGrid.addEventListener('click', () => {
  if (!activeSubtheme()) return;
  openNewGridModal();
});

const _btnNewFolderInGrids = document.getElementById('btn-new-folder-in-grids');
if (_btnNewFolderInGrids) {
  // Page Dossiers : emplacement prérempli = chemin affiché, et on reste sur la page après création.
  _btnNewFolderInGrids.addEventListener('click', () => openNewFolderModal(_foldersNavFolderId || null, true));
}

// ── Arbres des corbeilles (Bingo et Tier List) ───────────────────────────────
function _makeTreeNode(label, depth, collapsed, onToggle) {
  const row = document.createElement('div');
  row.className = 'tree-node-row';
  row.style.paddingLeft = (depth * 20) + 'px';

  const arrow = document.createElement('span');
  arrow.className = 'tree-arrow' + (collapsed ? ' collapsed' : '');
  arrow.innerHTML = '<i data-lucide="chevron-down"></i>';
  arrow.addEventListener('click', onToggle);
  row.appendChild(arrow);

  const name = document.createElement('span');
  name.className = 'tree-node-label';
  name.textContent = label;
  name.addEventListener('click', onToggle);
  row.appendChild(name);

  return row;
}

function _makeLeafRow(label, depth, actions) {
  const row = document.createElement('div');
  row.className = 'tree-leaf-row';
  row.style.paddingLeft = (depth * 20) + 'px';

  const icon = document.createElement('span');
  icon.className = 'tree-leaf-icon';
  icon.textContent = '—';
  row.appendChild(icon);

  const name = document.createElement('span');
  name.className = 'tree-leaf-label';
  name.textContent = label;
  row.appendChild(name);

  row.appendChild(_makeArchiveButtons(actions));

  return row;
}

function _makeArchiveButtons(actions) {
  const area = document.createElement('span');
  area.className = 'tree-leaf-actions';
  actions.forEach(({ text, cls, disabled, onClick }) => {
    const btn = document.createElement('button');
    btn.className = 'archived-theme-btn ' + cls;
    btn.innerHTML = text;
    if (disabled) btn.disabled = true;
    else btn.addEventListener('click', onClick);
    area.appendChild(btn);
  });
  return area;
}

const _foldersSortBtn = document.getElementById('folders-sort-btn');
if (_foldersSortBtn) {
  _foldersSortBtn.addEventListener('click', () => {
    _openSortMenu(_foldersSortBtn, _SORT_MODES, _folderSortMode('bingoFoldersSortMode'), mode => {
      localStorage.setItem('bingoFoldersSortMode', mode);
      renderFoldersPanelTree();
    });
  });
}

// ── Corbeille unifiée ──────────────────────────────────────────────────────────
const modalTrashUnified = document.getElementById('modal-trash-unified');
const trashEmptyConfirmInline = document.getElementById('trash-empty-confirm-inline');

function renderTrashList() {
  const container = document.getElementById('trash-list');
  container.innerHTML = '';
  const trash = state.trash || [];
  if (trash.length === 0) {
    container.innerHTML = '<p class="archived-empty">La corbeille est vide.</p>';
    return;
  }

  // Arborescence Thème → Sous-thème → Grille.
  // Les éléments supprimés emportent leurs enfants dans entry.data — on les affiche aussi.
  // Les enfants imbriqués sont affichés en lecture seule (pas de bouton individuel).
  const treeNodes = []; // ordre d'insertion préservé

  function _getOrCreateTNode(key, label) {
    let node = treeNodes.find(n => n.key === key);
    if (!node) { node = { key, label, themeEntry: null, subs: [] }; treeNodes.push(node); }
    else if (label && label !== '(thème supprimé)') node.label = label;
    return node;
  }
  function _getOrCreateSNode(tNode, key, label) {
    let node = tNode.subs.find(n => n.key === key);
    if (!node) { node = { key, label, subEntry: null, grids: [] }; tNode.subs.push(node); }
    else if (label && label !== '(dossier supprimé)') node.label = label;
    return node;
  }

  // IDs des grilles déjà présentes en entrée séparée dans trash (type:'grid')
  const separateGridIds = new Set(
    trash.filter(e => e.type === 'grid').map(e => e.data?.id).filter(Boolean)
  );

  trash.forEach((entry, origIdx) => {
    if (entry.type === 'folder' || entry.type === 'theme') {
      const tNode = _getOrCreateTNode('__t__' + origIdx, entry.data?.name || '?');
      tNode.themeEntry = { entry, origIdx };
      (entry.data?.folders || entry.data?.subthemes || []).forEach(sub => {
        const sNode = _getOrCreateSNode(tNode, '__s__' + sub.id, sub.name || '?');
        (sub.grids || []).forEach(g => {
          if (!separateGridIds.has(g.id)) sNode.grids.push({ name: g.name, fromParent: true });
        });
      });
      (entry.data?.grids || []).forEach(g => {
        const sNode = _getOrCreateSNode(tNode, '__direct__', '—');
        if (!separateGridIds.has(g.id)) sNode.grids.push({ name: g.name, fromParent: true });
      });
    } else if (entry.type === 'subtheme') {
      const pf = findFolderById(state.folders, entry.themeId);
      const tNode = _getOrCreateTNode(entry.themeId || '__orphan__', pf?.name || '(dossier supprimé)');
      const sNode = _getOrCreateSNode(tNode, entry.data?.id || ('sub_' + origIdx), entry.data?.name || '?');
      sNode.subEntry = { entry, origIdx };
      (entry.data?.grids || []).forEach(g => {
        if (!separateGridIds.has(g.id)) sNode.grids.push({ name: g.name, fromParent: true });
      });
    } else if (entry.type === 'grid') {
      const pf = findFolderById(state.folders, entry.folderId || entry.themeId);
      const tNode = _getOrCreateTNode(entry.folderId || entry.themeId || '__orphan__', pf?.name || '(dossier supprimé)');
      const sNode = _getOrCreateSNode(tNode, '__direct__', '—');
      const canRestore = !!pf;
      sNode.grids.push({ name: entry.data?.name || '?', fromParent: false, origIdx, canRestore });
    }
  });

  treeNodes.forEach(tNode => {
    const themeChildren = document.createElement('div');
    themeChildren.className = 'tree-children tree-hidden';
    let tCollapsed = true;
    const themeRow = _makeTreeNode(tNode.label, 0, tCollapsed, () => {
      tCollapsed = !tCollapsed;
      themeRow.querySelector('.tree-arrow').classList.toggle('collapsed', tCollapsed);
      themeChildren.classList.toggle('tree-hidden', tCollapsed);
    });
    if (tNode.themeEntry) {
      themeRow.appendChild(_makeArchiveButtons([{
        text: '<i data-lucide="corner-down-left"></i> Restaurer', cls: 'restore',
        onClick: () => { trashRestore(tNode.themeEntry.origIdx); }
      }]));
    }
    container.appendChild(themeRow);
    container.appendChild(themeChildren);

    tNode.subs.forEach(sNode => {
      const subChildren = document.createElement('div');
      subChildren.className = 'tree-children tree-hidden';
      let sCollapsed = true;
      const subRow = _makeTreeNode(sNode.label, 1, sCollapsed, () => {
        sCollapsed = !sCollapsed;
        subRow.querySelector('.tree-arrow').classList.toggle('collapsed', sCollapsed);
        subChildren.classList.toggle('tree-hidden', sCollapsed);
      });
      if (sNode.subEntry) {
        const parentExists = !!findFolderById(state.folders, sNode.subEntry.entry.themeId);
        subRow.appendChild(_makeArchiveButtons([{
          text: '<i data-lucide="corner-down-left"></i> Restaurer', cls: 'restore',
          disabled: !parentExists,
          onClick: () => { trashRestore(sNode.subEntry.origIdx); }
        }]));
      }
      themeChildren.appendChild(subRow);
      themeChildren.appendChild(subChildren);

      sNode.grids.forEach(g => {
        const actions = g.fromParent ? [] : [{
          text: '<i data-lucide="corner-down-left"></i> Restaurer', cls: 'restore',
          disabled: !g.canRestore,
          onClick: () => { trashRestore(g.origIdx); }
        }];
        subChildren.appendChild(_makeLeafRow(g.name, 2, actions));
      });
    });
  });
  if (window.lucide) lucide.createIcons({ root: container });
}

const modalTrashUnifiedOverlay = document.getElementById('modal-trash-unified-overlay');

async function openTrashUnified() {
  modalTrashUnified.classList.add('open');
  modalTrashUnifiedOverlay.classList.add('open');
  await _bingoEnsureTrashLoaded();
  renderTrashList();
}

function closeTrashUnified() {
  modalTrashUnified.classList.remove('open');
  modalTrashUnifiedOverlay.classList.remove('open');
  trashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('btn-trash-empty-all').classList.remove('hidden');
}
modalTrashUnifiedOverlay.addEventListener('click', closeTrashUnified);

// Confirmation inline (remplace le bouton "Vider" sur place, jamais un modal par-dessus le drawer
// Corbeille) : cf. tl-btn-trash-empty-all pour le pendant tier list.
document.getElementById('btn-trash-empty-all').addEventListener('click', (e) => {
  if ((state.trash || []).length === 0) return;
  e.currentTarget.classList.add('hidden');
  trashEmptyConfirmInline.classList.remove('hidden');
});
document.getElementById('btn-cancel-trash-empty').addEventListener('click', () => {
  trashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('btn-trash-empty-all').classList.remove('hidden');
});
document.getElementById('btn-confirm-trash-empty').addEventListener('click', () => {
  trashEmpty();
  trashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('btn-trash-empty-all').classList.remove('hidden');
  renderTrashList();
});

// ──────────────────────────────────────────────
// Initialisation
// ──────────────────────────────────────────────────────────────────────────────
// Navigation multi-pages
// ──────────────────────────────────────────────────────────────────────────────
(function setupNav() {
  const pages   = document.querySelectorAll('.page');

  // skipBingoContent : l'appelant fait lui-même le chargement + rendu Bingo juste après (switchFolder…)
  // — sinon la page Bingo serait reconstruite deux fois.
  window._switchPage = (target, skipBingoContent) => {
    if (!document.getElementById(`page-${target}`)) return;
    pages.forEach(p => p.classList.toggle('active', p.id === `page-${target}`));
    _currentPage = target;
    _placePageSwitcher(target);
    // Contenu lourd (grilles/images) chargé "à la demande" (cf _applyPrefsAndRender/listener d'index
    // tierlist, qui ne préchargent plus qu'en arrivant directement sur ces pages) : rattraper le
    // chargement ici si l'utilisateur navigue vers Bingo/Tier List après être arrivé sur l'accueil.
    if (target === 'bingo' && _firebaseReady && !skipBingoContent) _bingoLoadActivePageContent();
    if (target === 'tierlist') {
      if (_firebaseReady) _tlLoadActivePageContent();
      else if (_tlRenderDeferred) tlRender(); // rendu sauté pendant que la page était masquée (cf _tlRenderIfVisible)
    }
    if (typeof renderCurrentEventButton === 'function') renderCurrentEventButton();
    // La page Bingo peut avoir été rendue pendant qu'elle était masquée (display:none sur
    // un ancêtre) — les mesures de _adjustBingoGridSizes() étaient alors nulles/fausses et
    // rien ne les recalculait tant qu'aucune case n'était cliquée. Recalculer après paint
    // dès que Bingo redevient visible.
    if (target === 'bingo' && typeof _adjustBingoGridSizes === 'function') {
      requestAnimationFrame(_adjustBingoGridSizes);
    }
    // Même piège que Bingo ci-dessus : _adjustTlLayoutHeight() tourne à chaque tlRender(), mais
    // si la page tierlist était encore masquée à ce moment (ex. rendue une fois avant que l'onglet
    // ne soit cliqué), la mesure faisait un early-return et .tl-layout gardait son calc(100vh - 200px)
    // de base — trop grand une fois le panneau de contrôle réellement affiché, d'où le scroll de
    // page à la première visite. Recalculer après paint dès que Tier List redevient visible.
    if (target === 'tierlist' && typeof _adjustTlLayoutHeight === 'function') {
      requestAnimationFrame(_adjustTlLayoutHeight);
    }
    if (target === 'folders' && typeof _renderFoldersPage === 'function') _renderFoldersPage();
  };
})();

// ──────────────────────────────────────────────────────────────────────────────
// Sélecteur de page "LesMichels" : même place en haut à gauche sur toutes les pages (position en
// CSS). Sous "LesMichels" : le nom de la page affichée. Clic = menu des autres pages. Petit bouton
// Profil séparé tout en haut à droite (ouvre le menu Profil).
// ──────────────────────────────────────────────────────────────────────────────
function _placePageSwitcher(target) {
  const lbl = document.getElementById('page-switcher-label');
  if (lbl) lbl.textContent = ({ folders: 'Dossiers', bingo: 'Bingo', tierlist: 'Tier List' })[target] || '';
}
(function setupPageSwitcher() {
  const sw   = document.getElementById('page-switcher');
  const menu = document.getElementById('page-switcher-menu');
  if (!sw || !menu) return;
  _placePageSwitcher(_currentPage);
  const openMenuUnder = (m) => {
    const r = sw.getBoundingClientRect();
    m.style.top = (r.bottom + 6) + 'px';
    m.style.left = r.left + 'px';
    m.style.right = 'auto';
    m.classList.remove('hidden');
  };
  sw.addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('profile-menu')?.classList.add('hidden');
    if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
    menu.querySelectorAll('[data-page]').forEach(it => { it.style.display = it.dataset.page === _currentPage ? 'none' : ''; });
    openMenuUnder(menu);
  });
  menu.querySelectorAll('[data-page]').forEach(it => it.addEventListener('click', () => {
    _userNavigated = true;
    _switchPage(it.dataset.page);
    saveUserPrefs({ activePage: it.dataset.page });
  }));
  const profileBtn = document.getElementById('page-switcher-profile');
  profileBtn?.addEventListener('click', e => {
    e.stopPropagation();
    menu.classList.add('hidden');
    const profileMenu = document.getElementById('profile-menu');
    if (!profileMenu) return;
    if (!profileMenu.classList.contains('hidden')) { profileMenu.classList.add('hidden'); return; }
    const r = profileBtn.getBoundingClientRect();
    profileMenu.style.top = (r.bottom + 6) + 'px';
    profileMenu.style.left = 'auto';
    profileMenu.style.right = (window.innerWidth - r.right) + 'px';
    profileMenu.classList.remove('hidden');
  });
  document.addEventListener('click', () => menu.classList.add('hidden'));
})();

// ══════════════════════════════════════════════════════════════════════════════
// TIER LIST — logique complète
// ══════════════════════════════════════════════════════════════════════════════

// ──────────────────────────────────────────────
// État Tier List
// ──────────────────────────────────────────────
const TL_DEFAULT_TIERS = [
  { label: 'S', color: '#e85b47' },
  { label: 'A', color: '#e8a047' },
  { label: 'B', color: '#e8d447' },
  { label: 'C', color: '#6ac96a' },
  { label: 'D', color: '#5b9de8' },
];

const TL_PRESET_COLORS = [
  // Rangée 1
  '#FF0000', // rouge vif
  '#FFA500', // orange
  '#FFFF00', // jaune vif
  '#00FF00', // vert pur
  '#00FFFF', // cyan pur
  '#0000FF', // bleu pur
  '#9400D3', // violet vif
  '#000000', // noir
  '#FFFFFF', // blanc
  // Rangée 2
  '#800020', // bordeaux
  '#FF4500', // orange foncé
  '#FFD700', // jaune doré
  '#006400', // vert foncé
  '#008080', // turquoise foncé
  '#000080', // bleu marine
  '#4B0082', // violet foncé
  '#505050', // gris foncé
  '#A0A0A0', // gris moyen
  // Rangée 3
  '#FF69B4', // rose
  '#FFA500', // orange vif
  '#FFFFE0', // jaune pâle
  '#90EE90', // vert clair
  '#64FFFF', // cyan clair
  '#64B4FF', // bleu clair
  '#FF00FF', // fuchsia
  '#808080', // gris
  '#D3D3D3', // gris clair
];

// Presets de tiers par défaut — copiés dans tlState.tierPresets au premier chargement (voir
// _tlNormalizeIndex), marqués protected:true (voir tlOpenTiersSourceModal) : ni renommables ni
// supprimables, toujours affichés en tête avant un séparateur.
const TL_SEED_PRESETS = [
  { name: 'Standard', tiers: TL_DEFAULT_TIERS.map(t => ({ ...t })) },
  // Même ordre de labels (S→D) que Standard, mais couleurs inversées (bleu→rouge)
  { name: 'Inversé', tiers: TL_DEFAULT_TIERS.map((t, i) => ({ label: t.label, color: TL_DEFAULT_TIERS[TL_DEFAULT_TIERS.length - 1 - i].color })) },
];
function tlGetAllPresets() {
  return tlState.tierPresets || [];
}

// ── État ──────────────────────────────────────────────────────────────────────
let tlState = { tierlists: [], folders: [] };
let _tlRemoteUpdate = false; // anti-boucle Firebase
// _dbTierlist (racine) conservé UNIQUEMENT pour le .once() de migration au démarrage (§3 du plan de
// restructuration) — plus jamais lu/écrit ensuite. Le trio ci-dessous est la structure définitive :
// index (léger, toujours chargé) / data (un noeud par groupe, chargé à la demande) / trash (toujours
// chargé en entier, inchangé).
const _dbTierlist      = firebase.database().ref('tierlist');
const _dbTierlistIndex = firebase.database().ref('tierlist/index');
const _dbTierlistData  = firebase.database().ref('tierlist/data');
const _dbTierlistTrash = firebase.database().ref('tierlist/trash');

// Borne une taille d'image tierlist dans la plage valide (100–200), y compris une valeur
// stockée avant l'introduction de cette borne (ex: anciennes tierlists à 50/60/80).
function _tlClampImgSize(v) {
  return Math.max(100, Math.min(200, v || 100));
}

// Prefs tierlist — personnelles par utilisateur (non partagées)
let _tlLocalShowLabels      = null; // null = pas encore chargé
let _tlLocalImgSize         = null;
let _tlLocalUnplacedImgSize = null; // taille des images du cadre "Éléments non placés" (indépendante de la tierlist)
let _tlLocalUnplacedShowLabels = null; // afficher/masquer noms du cadre "Éléments non placés" (indépendant de la tierlist)
let _tlLocalUnplacedHidden  = false; // true = cadre "Éléments non placés" masqué (préférence locale)
let _tlLocalSingleRow       = false; // true = chaque tier sur une seule rangée, défilement horizontal (pref perso)
let _tlLocalSsUnplacedOnly  = false; // Diaporama : ne proposer que les non placés (pref perso, bouton "Non placés uniquement")
let _tlTierSearchText       = '';    // recherche dans les tiers (minuscules, sans accents), affichage seul, jamais sauvegardée
// Diaporama (cf _tlStartSlideshow) : état local seul, rien en Firebase.
let _tlSlideshowTlId = null;       // liste en diaporama (null = mode inactif)
let _tlSlideshowIds = [];          // historique des éléments affichés (flèche ←) ; le suivant est calculé (cf _tlSlideshowNextId)
let _tlSlideshowIdx = 0;           // élément affiché (position dans l'historique)
const _tlSlideshowSeen = new Set(); // éléments déjà proposés dans cette boucle (non placés puis placés, cf _tlSlideshowNextId)
let _tlSlideshowDragFromStage = false; // glisser en cours de l'élément affiché en grand (cf tlDrop)
let _tlSlideshowScrolledFor = null;    // élément|tier pour lequel le cadre Tiers a déjà défilé (cf _tlSlideshowMarkCard)
let _tlSlideshowRevealId = null;       // élément qui vient d'arriver dans un tier : à rendre entièrement visible au prochain rendu (cf _tlSlideshowMarkCard)
let _tlSlideshowAnimDir = 0;       // sens de l'animation "roulette" du prochain rendu (posé par _tlSlideshowGo)
const _tlSlideshowArCache = new Map(); // src → largeur/hauteur (préchargement des voisins : pas de saut à l'arrivée)
let _tlLocalUnplacedSortByList = {}; // { tierlistId: 'manual'|'alpha-desc'|'updatedAt'|'updatedAt-asc' } — absent = 'alpha' (A→Z, défaut)
let _tlLocalSplit          = null; // % de largeur allouée aux tiers (le reste va aux éléments non placés), null = pas encore chargé
let _tlLocalActiveTierlistId = null; // null = pas encore chargé
let _tlLocalActiveFolderId  = null; // dossier sélectionné (vide) sans tierlist active
let _tlLocalNoSelection     = false; // true = l'utilisateur a délibérément désélectionné
// Dossier actuellement ouvert dans le panneau Dossiers (null = racine) — indépendant de
// _tlLocalActiveFolderId : naviguer dans le panneau ne doit pas changer
// le dossier/tierlist actifs tant qu'on n'a pas explicitement "ouvert" quelque chose.
let _tlFoldersNavFolderId = null;

// Reconstruit le noeud léger tierlist/index depuis tlState (métas seulement, jamais tiers/unplaced/images).
function _tlBuildIndexPayload() {
  return {
    folders: tlState.folders || [],
    tierlists: (tlState.tierlists || []).map(tl => ({
      id: tl.id, name: tl.name, archived: !!tl.archived, softArchived: !!tl.softArchived, isTemplate: !!tl.isTemplate,
      templateId: tl.templateId, folderId: tl.folderId, groupRootId: _tlGroupRoot(tl).id,
      showLabels: tl.showLabels, imgSize: tl.imgSize, unplacedSort: tl.unplacedSort, maxImagesOverride: tl.maxImagesOverride,
    })),
    tierPresets: tlState.tierPresets || [],
    tierPresetsSeeded: !!tlState.tierPresetsSeeded,
  };
}

// Reconstruit le noeud tierlist/data/<groupRootId> depuis tlState pour CE groupe précis (root +
// toutes ses tierlists générées).
function _tlBuildGroupPayload(groupRootId) {
  const root = tlState.tierlists.find(t => t.id === groupRootId);
  const members = tlState.tierlists.filter(t => t.id === groupRootId || t.templateId === groupRootId);
  const data = { images: (root && root.images) || [], toPlaceImgId: (root && root.toPlaceImgId) || null, members: {} };
  members.forEach(m => {
    data.members[m.id] = { tiers: m.tiers || [], unplaced: m.unplaced || [], resolvedToPlaceIds: m.resolvedToPlaceIds || [] };
  });
  return data;
}

// sanitizeForFirebase (JSON.parse/stringify) élimine les éventuels `undefined` — Firebase refuse
// toute écriture contenant `undefined` avec une exception SYNCHRONE (non catchable par .catch()),
// ce qui plantait tout le script en cours (ex. tlDelete) et laissait l'UI bloquée jusqu'au F5.
function tlSaveIndex() {
  if (_tlRemoteUpdate) return;
  _tlAutoArchiveFolders();
  _dbTierlistIndex.set(sanitizeForFirebase(_tlBuildIndexPayload())).catch(e => console.warn('TL index save error:', e));
}

// Cache du dernier payload EFFECTIVEMENT écrit (ou reçu) par groupe, pour ne réécrire que les branches
// qui ont changé — évite de retransmettre `images` (lourd, base64) à chaque déplacement de case qui ne
// touche que `members/<id>.tiers/unplaced` (léger, IDs seulement). Perdu au rechargement de page (Map en
// mémoire) : le premier tlSaveGroup() de la session réécrit tout, sans risque.
// Forme : cf _tlGroupPayloadSnapshot — jamais le JSON du groupe entier : sérialiser/relire plusieurs Mo
// de base64 à chaque action coûtait des dizaines de ms avant même l'envoi.
const _tlLastGroupSnapshot = new Map();

// Id du groupe dont tlSaveGroup() est EN TRAIN d'appeler .set()/.update() : Firebase déclenche le
// listener du groupe actif de façon SYNCHRONE sur une écriture locale (même constat que l'index Bingo),
// avec exactement ce qu'on vient d'écrire — le handler de _tlSetActiveGroupSubscription s'en sert pour
// ignorer cet écho, qui relançait un tlRender() complet après chaque action (annulant les patchs ciblés
// du glisser-déposer). Un vrai changement distant n'arrive jamais pendant cet appel synchrone.
let _tlLocalGroupWrite = null;

// Empreinte d'un payload de groupe DÉJÀ passé par sanitizeForFirebase : images en copies superficielles
// (comparées champ par champ avec ===, ce qui ne recopie ni ne sérialise jamais les src base64), membres
// (ids seulement, légers) en JSON.
function _tlGroupPayloadSnapshot(payload) {
  const members = {};
  Object.keys(payload.members || {}).forEach(id => { members[id] = JSON.stringify(payload.members[id]); });
  return {
    images: (payload.images || []).map(img => (img && typeof img === 'object') ? { ...img } : img),
    toPlaceImgId: payload.toPlaceImgId,
    members,
  };
}

// Même image (mêmes champs, mêmes valeurs) ? Une valeur objet imbriquée compte toujours comme
// différente (=== sur deux copies) : au pire une réécriture en trop, jamais un changement oublié.
function _tlSameImage(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return a === b;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every(k => a[k] === b[k]);
}

function tlSaveGroup(groupRootId) {
  if (_tlRemoteUpdate || !groupRootId) return;
  const payload = sanitizeForFirebase(_tlBuildGroupPayload(groupRootId));
  const prev = _tlLastGroupSnapshot.get(groupRootId);
  const next = _tlGroupPayloadSnapshot(payload);
  if (prev === undefined) {
    // Rien d'écrit pour ce groupe depuis le chargement de la page : set() complet, comme avant.
    _tlLastGroupSnapshot.set(groupRootId, next);
    _tlLocalGroupWrite = groupRootId;
    try {
      _dbTierlistData.child(groupRootId).set(payload).catch(e => console.warn('TL group save error:', e));
    } finally {
      _tlLocalGroupWrite = null;
    }
    return;
  }
  const updates = {};
  if (prev.images === null) {
    // Positions côté Firebase inconnues (cf handler de _tlSetActiveGroupSubscription) : tableau complet.
    updates.images = payload.images;
  } else {
    // Images : seulement les entrées qui ont changé (ajouter/renommer une image n'envoie plus qu'elle,
    // au lieu de retransmettre tout le tableau base64 — plusieurs Mo qui bloquaient la connexion de
    // tout le monde). Toujours l'entrée COMPLÈTE, jamais un champ seul : une écriture concurrente qui
    // décalerait les positions ne peut ainsi jamais laisser d'image incomplète (sans id/src). Les
    // positions au-delà de la nouvelle longueur sont effacées : jamais de trou au milieu du tableau.
    const len = Math.max(next.images.length, prev.images.length);
    for (let i = 0; i < len; i++) {
      if (i >= next.images.length) updates['images/' + i] = null;
      else if (!_tlSameImage(next.images[i], prev.images[i])) updates['images/' + i] = payload.images[i];
    }
  }
  if (payload.toPlaceImgId !== prev.toPlaceImgId) updates.toPlaceImgId = payload.toPlaceImgId;
  const memberIds = new Set([...Object.keys(next.members), ...Object.keys(prev.members)]);
  memberIds.forEach(id => {
    if (next.members[id] !== prev.members[id]) updates['members/' + id] = payload.members[id] === undefined ? null : payload.members[id];
  });
  _tlLastGroupSnapshot.set(groupRootId, next);
  if (Object.keys(updates).length === 0) return;
  _tlLocalGroupWrite = groupRootId;
  try {
    _dbTierlistData.child(groupRootId).update(updates).catch(e => console.warn('TL group save error:', e));
  } finally {
    _tlLocalGroupWrite = null;
  }
}

// Corbeille : nœud séparé, toujours chargé/écrit en entier (contient déjà des snapshots complets —
// pas de chargement à la demande pour elle, cf. plan de restructuration).
function tlSaveTrash() {
  if (_tlRemoteUpdate) return;
  _dbTierlistTrash.set(sanitizeForFirebase(tlState.trash || [])).catch(e => console.warn('TL trash save error:', e));
}

// Faîtière (nom conservé — des dizaines de call sites existants). Écrit toujours l'index (léger), et
// le groupe SEULEMENT si un groupRootId a été explicitement modifié par l'appelant.
//
// Ordre important : le groupe est écrit AVANT l'index. Réagir à un nouveau snapshot d'index peut, en
// chaîne, déclencher un _tlEnsureGroupLoaded sur le groupe actif (ex. une tierlist tout juste créée
// devient active dans la même fonction qui appelle tlSave) — si l'index partait en premier, ce
// chargement lirait tierlist/data/<groupRootId> avant que tlSaveGroup n'ait eu la chance d'y écrire
// quoi que ce soit, et fusionnerait un groupe vide par-dessus les données qu'on vient de construire en
// mémoire (observé : tlCopy produisait une copie avec `images: []` malgré des données correctes,
// écrasées par ce chargement prématuré déclenché depuis le listener d'index lui-même).
function tlSave(groupRootId) {
  if (groupRootId) tlSaveGroup(groupRootId);
  tlSaveIndex();
}

function _tlNormalizeState(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return { tierlists: [], folders: [], trash: [], tierPresets: TL_SEED_PRESETS.map(p => ({ id: uid(), name: p.name, tiers: p.tiers.map(t => ({ ...t })), protected: true })), tierPresetsSeeded: true };
  }
  if (!Array.isArray(parsed.tierlists)) parsed.tierlists = [];
  if (!Array.isArray(parsed.folders)) parsed.folders = [];
  if (!Array.isArray(parsed.trash)) parsed.trash = [];
  if (!Array.isArray(parsed.tierPresets)) parsed.tierPresets = [];
  // Injecter les presets par défaut une seule fois (première utilisation), marqués protected:true
  // (ni renommables ni supprimables, cf. tlOpenTiersSourceModal) — tout preset personnalisé créé
  // ensuite par l'utilisateur reste librement modifiable/supprimable.
  let _tlPresetsSeededNow = false;
  if (!parsed.tierPresetsSeeded) {
    parsed.tierPresets = [
      ...TL_SEED_PRESETS.map(p => ({ id: uid(), name: p.name, tiers: p.tiers.map(t => ({ ...t })), protected: true })),
      ...parsed.tierPresets,
    ];
    parsed.tierPresetsSeeded = true;
    _tlPresetsSeededNow = true;
  }
  // Supprimer les anciens champs partagés s'ils existent encore en base
  delete parsed.activeTierlistId;
  delete parsed.noSelection;
  // Firebase supprime les tableaux vides — restaurer items/unplaced
  parsed.tierlists.forEach(tl => {
    if (!Array.isArray(tl.images)) tl.images = [];
    if (!Array.isArray(tl.unplaced)) tl.unplaced = [];
    if (!Array.isArray(tl.tiers)) tl.tiers = [];
    tl.tiers.forEach(tier => { if (!Array.isArray(tier.items)) tier.items = []; });
  });
  // Migration : avant l'introduction du groupe partagé, une tierlist générée depuis un template
  // recevait sa propre copie d'images (ids différents de ceux du template). Le template est
  // désormais l'unique source lue (_tlGetGroupImages) — on fusionne donc ici, une seule fois,
  // les images encore locales à une tierlist générée dans les images de son template, en
  // conservant leurs ids d'origine (référencés par tiers[].items/unplaced).
  let _tlMigrated = _tlPresetsSeededNow;
  parsed.tierlists.forEach(tl => {
    if (tl.isTemplate || !tl.templateId || tl.images.length === 0) return;
    const template = parsed.tierlists.find(t => t.id === tl.templateId && t.isTemplate);
    if (!template) return;
    const existingIds = new Set(template.images.map(i => i.id));
    tl.images.forEach(img => { if (!existingIds.has(img.id)) { template.images.push(img); existingIds.add(img.id); } });
    tl.images = [];
    _tlMigrated = true;
  });
  // Nettoyage : la migration ci-dessus a pu, par le passé, dupliquer des images identiques (même
  // contenu, ids différents) venant de plusieurs tierlists générées dans un même template — gonflant
  // artificiellement son compteur d'éléments. On déduplique chaque template par contenu réel (src pour
  // une image, name+color pour une carte texte), en remappant toutes les références (unplaced/tiers)
  // de tous les membres du groupe vers l'id conservé, puis on retire les ids orphelins (qui ne
  // pointent plus vers aucune image existante).
  parsed.tierlists.forEach(template => {
    if (!template.isTemplate || !Array.isArray(template.images) || template.images.length === 0) return;
    const keyOf = img => img.type === 'text' ? 'text:' + img.name + ':' + img.color : 'img:' + img.src;
    const seen = new Map(); // clé de contenu -> id conservé
    const idRemap = new Map(); // id dupliqué -> id conservé
    const dedupedImages = [];
    template.images.forEach(img => {
      const key = keyOf(img);
      if (seen.has(key)) {
        idRemap.set(img.id, seen.get(key));
      } else {
        seen.set(key, img.id);
        dedupedImages.push(img);
      }
    });
    if (idRemap.size === 0) return;
    template.images = dedupedImages;
    const validIds = new Set(dedupedImages.map(i => i.id));
    const members = parsed.tierlists.filter(t => t.id === template.id || t.templateId === template.id);
    members.forEach(member => {
      const remapAndDedupe = ids => {
        const out = [];
        const outSeen = new Set();
        ids.forEach(id => {
          const realId = idRemap.get(id) || id;
          if (validIds.has(realId) && !outSeen.has(realId)) { out.push(realId); outSeen.add(realId); }
        });
        return out;
      };
      member.unplaced = remapAndDedupe(member.unplaced || []);
      (member.tiers || []).forEach(tier => { tier.items = remapAndDedupe(tier.items || []); });
    });
    _tlMigrated = true;
  });
  // Réparation : le même bug historique du Ctrl+V (cf. plus bas) a aussi pu écrire un id d'image dans
  // unplaced/tiers d'un membre SANS jamais créer l'image correspondante dans root.images (l'ancien
  // code faisait les deux opérations sur des objets différents — tl.images d'un côté, tl.unplaced de
  // l'autre — donc l'une des deux a pu se perdre selon l'ordre exact des sync Firebase). Résultat :
  // un id fantôme, compté dans "non placés" (tlRenderUnplaced ne filtre le rendu des cartes que via
  // `if (img)`, pas le compteur lui-même) mais invisible et impossible à cliquer/supprimer puisque
  // tlFindImage ne le retrouve dans aucune image existante. On retire ici tout id de unplaced/tiers
  // qui ne correspond à aucune image de root.images, pour tous les membres du groupe (le template
  // compris, puisqu'il peut aussi porter un toPlaceImgId orphelin).
  parsed.tierlists.forEach(template => {
    if (!template.isTemplate) return;
    const validIds = new Set((template.images || []).map(i => i.id));
    const members = parsed.tierlists.filter(t => t.id === template.id || t.templateId === template.id);
    members.forEach(member => {
      const beforeUnplaced = member.unplaced.length;
      member.unplaced = member.unplaced.filter(id => validIds.has(id));
      if (member.unplaced.length !== beforeUnplaced) _tlMigrated = true;
      (member.tiers || []).forEach(tier => {
        const beforeItems = tier.items.length;
        tier.items = tier.items.filter(id => validIds.has(id));
        if (tier.items.length !== beforeItems) _tlMigrated = true;
      });
    });
    if (template.toPlaceImgId && !validIds.has(template.toPlaceImgId)) {
      template.toPlaceImgId = null;
      _tlMigrated = true;
    }
  });
  // Réparation : bug historique (Ctrl+V ajoutait l'image sur tl.images/tl.unplaced du seul membre
  // actif au lieu de root.images + unplaced de TOUS les membres, cf. paste listener) a pu laisser des
  // images présentes dans root.images sans être référencées par certains participants — invisibles
  // pour eux, et un compteur "non placés" qui ne correspond plus au nombre de cartes réellement
  // rendues chez le membre qui les a collées (l'image existe bien dans root.images, mais si elle a
  // ensuite été fusionnée/dédupliquée ci-dessus son id remappé n'a jamais été ajouté ailleurs que là
  // où il existait déjà). On raccroche chaque image manquante à la zone "non placés" de chaque
  // participant qui ne la référence encore nulle part, pour que tous les membres d'un même groupe
  // aient toujours le même total d'éléments.
  parsed.tierlists.forEach(template => {
    if (!template.isTemplate || !Array.isArray(template.images) || template.images.length === 0) return;
    // Le template lui-même a sa propre zone "non placés" (il ne place juste jamais rien dans ses
    // tiers, cf. garde-fou tl.isTemplate && targetZoneId !== '__unplaced__') — il doit donc être
    // réparé comme n'importe quel membre, sinon une image ajoutée par le bug ne réapparaît que chez
    // les participants et reste absente du template lui-même.
    const members = parsed.tierlists.filter(t => t.id === template.id || t.templateId === template.id);
    if (members.length === 0) return;
    const allImgIds = template.images.map(i => i.id);
    members.forEach(member => {
      const referenced = new Set(member.unplaced || []);
      (member.tiers || []).forEach(tier => tier.items.forEach(id => referenced.add(id)));
      allImgIds.forEach(id => {
        if (!referenced.has(id)) { member.unplaced.push(id); referenced.add(id); _tlMigrated = true; }
      });
    });
  });
  // Nettoyage défensif : un toPlaceImgId dont tous les participants existants ont déjà résolu
  // (typiquement des données antérieures à l'ajout de _tlClearToPlaceIfAllResolved, ou un état
  // Firebase resté figé) doit être effacé au chargement — sinon une tierlist créée ensuite hérite
  // à tort d'un "élément en attente" alors que le groupe a déjà terminé.
  parsed.tierlists.forEach(template => {
    if (!template.isTemplate || !template.toPlaceImgId) return;
    const participants = parsed.tierlists.filter(t => t.templateId === template.id && !t.isTemplate);
    const imgId = template.toPlaceImgId;
    const isResolved = m => (m.resolvedToPlaceIds || []).includes(imgId) || (m.tiers || []).some(t => t.items.includes(imgId));
    if (participants.length > 0 && participants.every(isResolved)) {
      template.toPlaceImgId = null;
    }
  });
  parsed._tlMigrated = _tlMigrated;
  return parsed;
}

// ── Split index / data par groupe (restructuration Firebase) ─────────────────────────────────
// _tlNormalizeState ci-dessus reste utilisée UNE SEULE FOIS par _tlMigrateOldFormat (réparation du
// legacy avant conversion). Pour le fonctionnement normal (après migration), l'état est scindé :
// - _tlNormalizeIndex   : légère, appliquée à CHAQUE snapshot de tierlist/index.
// - _tlNormalizeGroupData / _tlMergeGroupDataIntoState : appliquées à CHAQUE chargement/snapshot
//   d'un groupe précis (tierlist/data/<groupRootId>) — contiennent les 4 passes de
//   migration/dédup/réparation ci-dessus, à l'IDENTIQUE dans leur logique interne, seul leur
//   périmètre change (un seul groupe reçu en paramètre au lieu d'une boucle sur toute la base).

function _tlNormalizeIndex(rawIndex) {
  const parsed = (rawIndex && typeof rawIndex === 'object') ? rawIndex : {};
  if (!Array.isArray(parsed.tierlists)) parsed.tierlists = [];
  if (!Array.isArray(parsed.folders)) parsed.folders = [];
  if (!Array.isArray(parsed.tierPresets)) parsed.tierPresets = [];
  // Injecter les presets par défaut une seule fois (première utilisation), marqués protected:true
  // (ni renommables ni supprimables, cf. tlOpenTiersSourceModal) — tout preset personnalisé créé
  // ensuite par l'utilisateur reste librement modifiable/supprimable.
  if (!parsed.tierPresetsSeeded) {
    parsed.tierPresets = [
      ...TL_SEED_PRESETS.map(p => ({ id: uid(), name: p.name, tiers: p.tiers.map(t => ({ ...t })), protected: true })),
      ...parsed.tierPresets,
    ];
    parsed.tierPresetsSeeded = true;
  }
  // Réparation : les comptes déjà seedés avant l'introduction de protected:true (ci-dessus) ont
  // leurs 2 presets Standard/Inversé d'origine en tête de tierPresets mais sans ce flag — recalculé
  // ici à chaque snapshot (comme le seed initial juste au-dessus) jusqu'à ce qu'une sauvegarde le
  // persiste, sans jamais dupliquer ni re-marquer un preset personnalisé de l'utilisateur.
  if (parsed.tierPresetsSeeded && parsed.tierPresets.length >= 2 && parsed.tierPresets[0].protected === undefined) {
    parsed.tierPresets[0].protected = true;
    parsed.tierPresets[1].protected = true;
  }
  return parsed;
}

// Reçoit rawGroupData = { images, toPlaceImgId, members: { <tierlistId>: {tiers, unplaced, resolvedToPlaceIds} } }
// tel que stocké sous tierlist/data/<groupRootId>. `rootId`/`memberMetas` viennent de l'index déjà en
// mémoire (tlState.tierlists) — nécessaires pour reconstituer, le temps de cette fonction, les objets
// tierlist complets qu'attendent les 4 passes historiques (id/isTemplate/templateId + champs lourds).
function _tlNormalizeGroupData(groupRootId, rawGroupData) {
  const data = (rawGroupData && typeof rawGroupData === 'object') ? rawGroupData : {};
  // Images écrites position par position (cf tlSaveGroup) : deux écritures concurrentes peuvent
  // laisser un trou dans le tableau — Firebase le relit alors avec une case vide, ou comme un objet
  // {"0":…, "2":…}. Recoller dans l'ordre des positions et retirer les entrées vides (persisté via
  // _tlMigrated) plutôt que de planter sur une case vide ou de jeter toutes les images.
  let _tlImagesRepaired = false;
  if (data.images && typeof data.images === 'object' && !Array.isArray(data.images)) {
    data.images = Object.keys(data.images).sort((a, b) => Number(a) - Number(b)).map(k => data.images[k]);
    _tlImagesRepaired = true;
  }
  if (!Array.isArray(data.images)) data.images = [];
  const _tlValidImages = data.images.filter(img => img && typeof img === 'object' && img.id);
  if (_tlValidImages.length !== data.images.length) { data.images = _tlValidImages; _tlImagesRepaired = true; }
  if (!data.members || typeof data.members !== 'object') data.members = {};

  // Les métas légères (id/isTemplate/templateId/folderId...) de tous les membres du groupe sont déjà
  // dans l'index (tlState.tierlists) — on les combine ici avec les champs lourds reçus pour
  // reconstituer temporairement des objets tierlist complets, format attendu par les 4 passes
  // ci-dessous (reprises telles quelles de _tlNormalizeState, cf. commentaires d'origine plus haut).
  const memberMetas = tlState.tierlists.filter(t => t.id === groupRootId || t.templateId === groupRootId);
  // Garantir une entrée `members` pour chaque membre connu de l'index (Firebase supprime les objets
  // vides) et restaurer les tableaux vides par membre.
  memberMetas.forEach(meta => {
    if (!data.members[meta.id]) data.members[meta.id] = {};
    const m = data.members[meta.id];
    if (!Array.isArray(m.tiers)) m.tiers = [];
    if (!Array.isArray(m.unplaced)) m.unplaced = [];
    m.tiers.forEach(tier => { if (!Array.isArray(tier.items)) tier.items = []; });
  });

  // Vue synthétique : un tableau d'objets "tierlist complets" (méta index + champs lourds data),
  // ainsi qu'un objet root synthétique portant images/toPlaceImgId — même forme que ce que lisaient
  // les 4 passes historiques sur `parsed.tierlists`, mais restreinte à ce seul groupe.
  // Le ROOT du groupe porte les images/toPlaceImgId — que ce soit un template (cas normal, groupe
  // avec tierlists générées) ou une tierlist libre (vestige, groupRootId = son propre id, cf. plan
  // §1) : c'est `meta.id === groupRootId` qui identifie le root, PAS `meta.isTemplate` (une tierlist
  // libre n'est jamais un template mais est quand même root de son propre groupe à elle seule).
  const synthList = memberMetas.map(meta => {
    const heavy = data.members[meta.id];
    const isRoot = meta.id === groupRootId;
    return Object.assign({}, meta, {
      images: isRoot ? data.images : [],
      toPlaceImgId: isRoot ? (data.toPlaceImgId || null) : undefined,
      tiers: heavy.tiers,
      unplaced: heavy.unplaced,
      resolvedToPlaceIds: heavy.resolvedToPlaceIds || [],
    });
  });

  let _tlMigrated = _tlImagesRepaired;

  // Migration : images encore locales à une tierlist générée (ancien format, avant fusion dans le
  // template) — cf. commentaire d'origine dans _tlNormalizeState.
  synthList.forEach(tl => {
    if (tl.isTemplate || !tl.templateId || tl.images.length === 0) return;
    const template = synthList.find(t => t.id === tl.templateId && t.isTemplate);
    if (!template) return;
    const existingIds = new Set(template.images.map(i => i.id));
    tl.images.forEach(img => { if (!existingIds.has(img.id)) { template.images.push(img); existingIds.add(img.id); } });
    tl.images = [];
    _tlMigrated = true;
  });

  // Nettoyage : dédup des images par contenu réel + remap des références — cf. commentaire d'origine.
  synthList.forEach(template => {
    if (!template.isTemplate || !Array.isArray(template.images) || template.images.length === 0) return;
    const keyOf = img => img.type === 'text' ? 'text:' + img.name + ':' + img.color : 'img:' + img.src;
    const seen = new Map();
    const idRemap = new Map();
    const dedupedImages = [];
    template.images.forEach(img => {
      const key = keyOf(img);
      if (seen.has(key)) {
        idRemap.set(img.id, seen.get(key));
      } else {
        seen.set(key, img.id);
        dedupedImages.push(img);
      }
    });
    if (idRemap.size === 0) return;
    template.images = dedupedImages;
    const validIds = new Set(dedupedImages.map(i => i.id));
    const members = synthList.filter(t => t.id === template.id || t.templateId === template.id);
    members.forEach(member => {
      const remapAndDedupe = ids => {
        const out = [];
        const outSeen = new Set();
        ids.forEach(id => {
          const realId = idRemap.get(id) || id;
          if (validIds.has(realId) && !outSeen.has(realId)) { out.push(realId); outSeen.add(realId); }
        });
        return out;
      };
      member.unplaced = remapAndDedupe(member.unplaced || []);
      (member.tiers || []).forEach(tier => { tier.items = remapAndDedupe(tier.items || []); });
    });
    _tlMigrated = true;
  });

  // Réparation : id fantôme dans unplaced/tiers sans image correspondante dans root.images — cf.
  // commentaire d'origine.
  synthList.forEach(template => {
    if (!template.isTemplate) return;
    const validIds = new Set((template.images || []).map(i => i.id));
    const members = synthList.filter(t => t.id === template.id || t.templateId === template.id);
    members.forEach(member => {
      const beforeUnplaced = member.unplaced.length;
      member.unplaced = member.unplaced.filter(id => validIds.has(id));
      if (member.unplaced.length !== beforeUnplaced) _tlMigrated = true;
      (member.tiers || []).forEach(tier => {
        const beforeItems = tier.items.length;
        tier.items = tier.items.filter(id => validIds.has(id));
        if (tier.items.length !== beforeItems) _tlMigrated = true;
      });
    });
    if (template.toPlaceImgId && !validIds.has(template.toPlaceImgId)) {
      template.toPlaceImgId = null;
      _tlMigrated = true;
    }
  });

  // Réparation : images de root.images non référencées par certains participants — cf. commentaire d'origine.
  synthList.forEach(template => {
    if (!template.isTemplate || !Array.isArray(template.images) || template.images.length === 0) return;
    const members = synthList.filter(t => t.id === template.id || t.templateId === template.id);
    if (members.length === 0) return;
    const allImgIds = template.images.map(i => i.id);
    members.forEach(member => {
      const referenced = new Set(member.unplaced || []);
      (member.tiers || []).forEach(tier => tier.items.forEach(id => referenced.add(id)));
      allImgIds.forEach(id => {
        if (!referenced.has(id)) { member.unplaced.push(id); referenced.add(id); _tlMigrated = true; }
      });
    });
  });

  // toPlaceImgId = élément encadré en blanc pour tout le groupe (refonte 2026-11-19, ex-zone "à
  // placer") : il reste encadré même une fois placé par tout le monde — plus de nettoyage "tous
  // résolus" ici. Les anciennes données où il avait été retiré des non-placés sont réparées par la
  // passe "images non référencées" ci-dessus (il y revient).

  // Reporter les résultats (potentiellement modifiés par les passes ci-dessus) dans `data`.
  const rootSynth = synthList.find(t => t.id === groupRootId);
  data.images = rootSynth ? rootSynth.images : (data.images || []);
  data.toPlaceImgId = rootSynth ? (rootSynth.toPlaceImgId || null) : (data.toPlaceImgId || null);
  synthList.forEach(tl => {
    data.members[tl.id] = { tiers: tl.tiers, unplaced: tl.unplaced, resolvedToPlaceIds: tl.resolvedToPlaceIds || [] };
  });

  data._tlMigrated = _tlMigrated;
  return data;
}

// Fusionne les champs lourds d'un groupe (déjà normalisés par _tlNormalizeGroupData) dans les objets
// légers déjà présents dans tlState.tierlists (Object.assign ciblé, jamais de remplacement complet
// d'objet — préserve toute référence déjà tenue ailleurs, ex. tlActiveTierlist() capturée localement).
function _tlMergeGroupDataIntoState(groupRootId, rawGroupData) {
  const data = _tlNormalizeGroupData(groupRootId, rawGroupData);
  const needsSave = data._tlMigrated;
  delete data._tlMigrated;
  tlState.tierlists.forEach(tl => {
    if (tl.id !== groupRootId && tl.templateId !== groupRootId) return;
    const heavy = data.members[tl.id];
    if (heavy) Object.assign(tl, { tiers: heavy.tiers, unplaced: heavy.unplaced, resolvedToPlaceIds: heavy.resolvedToPlaceIds || [] });
    if (tl.id === groupRootId) Object.assign(tl, { images: data.images, toPlaceImgId: data.toPlaceImgId || null });
  });
  const root = tlState.tierlists.find(t => t.id === groupRootId);
  if (root) _tlCacheSrcs(root);
  return needsSave;
}

// Migration ancien format (racine `tierlist` = {tierlists, folders, trash, tierPresets...}) vers le
// nouveau format index/data. Retourne null si déjà au nouveau format (ou base vide) — dans ce cas
// rien à écrire, le trio de listeners définitifs prend le relais directement.
function _tlMigrateOldFormat(raw) {
  if (!raw || !Array.isArray(raw.tierlists)) return null; // déjà nouveau format (ou vide)
  const normalized = _tlNormalizeState(raw); // réutilise l'ancienne fonction une dernière fois pour réparer le legacy
  const localGroupRoot = tl => {
    if (!tl) return null;
    if (tl.isTemplate) return tl;
    if (tl.templateId) {
      const t = normalized.tierlists.find(x => x.id === tl.templateId && x.isTemplate);
      if (t) return t;
    }
    return tl;
  };
  const index = { folders: normalized.folders, tierlists: [], tierPresets: normalized.tierPresets, tierPresetsSeeded: normalized.tierPresetsSeeded };
  const data = {};
  normalized.tierlists.forEach(tl => {
    const root = localGroupRoot(tl);
    index.tierlists.push({
      id: tl.id, name: tl.name, archived: tl.archived, isTemplate: tl.isTemplate,
      templateId: tl.templateId, folderId: tl.folderId, groupRootId: root.id,
      showLabels: tl.showLabels, imgSize: tl.imgSize, unplacedSort: tl.unplacedSort, maxImagesOverride: tl.maxImagesOverride,
    });
    if (!data[root.id]) data[root.id] = { images: root.images || [], toPlaceImgId: root.toPlaceImgId || null, members: {} };
    data[root.id].members[tl.id] = { tiers: tl.tiers, unplaced: tl.unplaced, resolvedToPlaceIds: tl.resolvedToPlaceIds || [] };
  });
  return { index, data, trash: normalized.trash || [] };
}

// ── Stack Undo ─────────────────────────────────────────────────────────────────
// Historique local à CET utilisateur (jamais synchronisé) : chaque entrée décrit une opération
// inverse ciblée (déplacer/ajouter/supprimer/renommer une image, ajouter/modifier/supprimer/réordonner
// un tier) plutôt qu'un snapshot complet de tlState. Un snapshot global se rejouait par-dessus l'état
// reçu entre-temps d'un autre utilisateur (via _dbTierlist.on('value')), écrasant son travail — une
// opération ciblée se réapplique sur l'état COURANT et ne touche que ce qu'elle décrit, donc les actions
// d'un autre utilisateur survenues entre-temps restent intactes. Portée volontairement limitée à
// images + tiers (le reste — dossiers, tierlists entières, archivage... — n'est pas couvert par Annuler).
const _TL_UNDO_MAX = 10;
let _tlUndoStack = []; // chaque entrée = { tierlistId, groupRootId, type, ...payload }

// Cache global id→src : alimenté à chaque import/paste, jamais vidé.
// Permet de restaurer les src même si l'image a été supprimée de tlState.
const _tlSrcCache = {};

function _tlCacheSrcs(tl) {
  (tl.images || []).forEach(img => { if (img.src) _tlSrcCache[img.id] = img.src; });
}

function _tlPushUndoOp(op) {
  _tlUndoStack.push(op);
  if (_tlUndoStack.length > _TL_UNDO_MAX) _tlUndoStack.shift();
  tlUpdateUndoBtn();
}

// Retrouve où se trouve imgId dans la tierlist tl : '__unplaced__' ou l'id d'un tier, avec l'index.
function _tlLocateImage(tl, imgId) {
  const uIdx = tl.unplaced.indexOf(imgId);
  if (uIdx !== -1) return { zone: '__unplaced__', index: uIdx };
  for (const tier of tl.tiers) {
    const idx = tier.items.indexOf(imgId);
    if (idx !== -1) return { zone: tier.id, index: idx };
  }
  return null;
}

function _tlRemoveImageFromAllZones(tl, imgId) {
  tl.unplaced = tl.unplaced.filter(id => id !== imgId);
  tl.tiers.forEach(t => { t.items = t.items.filter(id => id !== imgId); });
}

function _tlPlaceImageAt(tl, imgId, zone, index) {
  const list = zone === '__unplaced__' ? tl.unplaced : (tl.tiers.find(t => t.id === zone) || {}).items;
  if (!list) { tl.unplaced.push(imgId); return; }
  const idx = Math.max(0, Math.min(index, list.length));
  list.splice(idx, 0, imgId);
}

function tlUndo() {
  if (_tlUndoStack.length === 0) return;
  const op = _tlUndoStack.pop();
  const tl = tlState.tierlists.find(t => t.id === op.tierlistId);
  if (!tl) { tlUpdateUndoBtn(); return; }
  const root = op.groupRootId ? (tlState.tierlists.find(t => t.id === op.groupRootId) || tl) : tl;

  switch (op.type) {
    case 'moveImage':
      _tlRemoveImageFromAllZones(tl, op.imgId);
      _tlPlaceImageAt(tl, op.imgId, op.fromZone, op.fromIndex);
      break;
    case 'addImage': {
      if (!root.images) root.images = [];
      const idx = root.images.findIndex(i => i.id === op.imgId);
      if (idx !== -1) root.images.splice(idx, 1);
      _tlGetGroupMembers(tl).forEach(member => _tlRemoveImageFromAllZones(member, op.imgId));
      break;
    }
    case 'deleteImage':
      if (op.img.src) _tlSrcCache[op.img.id] = op.img.src;
      (root.images || (root.images = [])).push(op.img);
      const member = tlState.tierlists.find(t => t.id === op.tierlistId);
      if (member) _tlPlaceImageAt(member, op.img.id, op.zone, op.index);
      break;
    case 'renameImage': {
      const img = (root.images || []).find(i => i.id === op.imgId);
      if (img) img.name = op.oldName;
      break;
    }
    case 'replaceImage': {
      const img = (root.images || []).find(i => i.id === op.imgId);
      if (img && op.oldType === 'text') {
        // Annule "Associer une image" : l'élément redevient une carte texte.
        img.type = 'text';
        img.color = op.oldColor || TL_TEXT_CARD_COLOR;
        delete img.src;
      } else if (img) { img.src = op.oldSrc; _tlSrcCache[img.id] = op.oldSrc; }
      break;
    }
    case 'addTier':
      tl.tiers = tl.tiers.filter(t => t.id !== op.tierId);
      break;
    case 'deleteTier': {
      const idx = Math.max(0, Math.min(op.index, tl.tiers.length));
      tl.tiers.splice(idx, 0, op.tier);
      op.tier.items.forEach(imgId => { tl.unplaced = tl.unplaced.filter(id => id !== imgId); });
      break;
    }
    case 'editTier': {
      const tier = tl.tiers.find(t => t.id === op.tierId);
      if (tier) { tier.label = op.oldLabel; tier.color = op.oldColor; }
      break;
    }
    case 'reorderTier': {
      const fromIdx = tl.tiers.findIndex(t => t.id === op.tierId);
      if (fromIdx !== -1) {
        const [moved] = tl.tiers.splice(fromIdx, 1);
        tl.tiers.splice(Math.max(0, Math.min(op.fromIndex, tl.tiers.length)), 0, moved);
      }
      break;
    }
    case 'replaceTiers': {
      tl.tiers = op.oldTiers;
      tl.unplaced = op.oldUnplaced;
      break;
    }
  }
  if (op.type === 'moveImage' && _tlSlideshowTlId === tl.id) {
    // Diaporama : revenir sur l'élément dont le placement est annulé (occurrence la plus proche avant).
    let i = _tlSlideshowIds.lastIndexOf(op.imgId, _tlSlideshowIdx);
    if (i === -1) i = _tlSlideshowIds.indexOf(op.imgId);
    if (i !== -1) _tlSlideshowIdx = i;
  }
  tlSave(_tlGroupRoot(tl).id);
  tlRender(); // redessine aussi la Comparaison si elle est affichée (cf _tlRefreshCompareView)
  tlUpdateUndoBtn();
}

function tlUpdateUndoBtn() {
  const btn = document.getElementById('tl-btn-undo');
  if (btn) btn.disabled = _tlUndoStack.length === 0;
  const tl = tlActiveTierlist();
  const hasPlaced = tl ? tl.tiers.some(tier => tier.items.length > 0) : false;
  if (tlBtnReset) { tlBtnReset.disabled = !hasPlaced; tlBtnReset.style.opacity = hasPlaced ? '' : '0.4'; tlBtnReset.style.cursor = hasPlaced ? '' : 'not-allowed'; }
}

function tlActiveTierlist() {
  return tlState.tierlists.find(tl => tl.id === _tlLocalActiveTierlistId) || null;
}

// Dossier "actuellement sélectionné" pour préremplir le parent d'un nouveau dossier/template :
// le dossier vide explicitement cliqué, sinon le dossier de la tierlist/template actif.
function _tlCurrentSelectedFolderId() {
  if (_tlLocalActiveFolderId) return _tlLocalActiveFolderId;
  const tl = tlActiveTierlist();
  return tl ? _tlEffectiveFolderId(tl) : null;
}

function tlDefaultTierlist(name, isTemplate = false) {
  return {
    id: uid(),
    name,
    archived: false,
    showLabels: true,
    imgSize: 100,
    unplacedSort: 'manual',
    isTemplate,
    tiers: TL_DEFAULT_TIERS.map(t => ({ id: uid(), label: t.label, color: t.color, items: [] })),
    unplaced: [],
    images: [],
  };
}

// Mode de tri de la zone "non placés" : préférence personnelle de l'utilisateur, par liste (jamais
// stockée dans la tierlist partagée — tl.unplacedSort est un ancien champ, ignoré désormais).
function _tlUnplacedSortMode(tl) {
  const mode = (tl && _tlLocalUnplacedSortByList[tl.id]) || 'alpha'; // défaut : A→Z
  return mode === 'updatedAt-asc' ? 'updatedAt' : mode; // "Ancien→récent" supprimé
}

// Copie triée de tl.unplaced pour l'affichage — ne mute jamais tl.unplaced (le drag&drop manuel s'appuie dessus)
// Modes : 'manual' (ordre réel de tl.unplaced) | 'alpha'/'alpha-desc' (nom) | 'updatedAt'/'updatedAt-asc' (date de modification, récent→ancien par défaut)
// Tri appliqué à chaque rendu : un élément ajouté plus tard prend directement sa place triée.
function _tlGetSortedUnplaced(tl) {
  const ids = tl.unplaced.slice();
  const mode = _tlUnplacedSortMode(tl);
  if (mode === 'manual') return ids;
  // Images indexées une seule fois (même résultat que tlFindImage, sans le refaire à chaque comparaison).
  const byId = new Map();
  _tlGetGroupImages(tl).forEach(img => { if (!byId.has(img.id)) byId.set(img.id, img); });
  const find = id => byId.get(id) || null;
  if (mode === 'alpha' || mode === 'alpha-desc') {
    ids.sort((a, b) => {
      const ia = find(a), ib = find(b);
      return (ia ? ia.name : '').localeCompare(ib ? ib.name : '', 'fr', { sensitivity: 'base' });
    });
    if (mode === 'alpha-desc') ids.reverse();
    return ids;
  }
  if (mode === 'updatedAt' || mode === 'updatedAt-asc') {
    ids.sort((a, b) => {
      const ia = find(a), ib = find(b);
      return (ib?.updatedAt || 0) - (ia?.updatedAt || 0);
    });
    if (mode === 'updatedAt-asc') ids.reverse();
    return ids;
  }
  // 'manual' : ordre réel de tl.unplaced
  return ids;
}

// ── Dossiers ──────────────────────────────────────────────────────────────────
// Structure : folders = [{ id, name, archived, open, parentId }]
// tierlists[].folderId = id du dossier parent (ou null)
// folders[].parentId   = id du dossier parent (ou null = racine)

function tlDefaultFolder(name, parentId, numbering = null) {
  const now = Date.now();
  return { id: uid(), name, archived: false, open: true, parentId: parentId || null, createdAt: now, updatedAt: now, numbering: numbering || null };
}

// Remonte updatedAt = Date.now() sur folderId et tous ses ancêtres (pour le tri "Date de modification").
function tlTouchFolderChain(folderId) {
  if (!folderId) return;
  const now = Date.now();
  let current = (tlState.folders || []).find(f => f.id === folderId);
  while (current) {
    current.updatedAt = now;
    current = current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  }
}

// Dossier réel d'une tierlist : celui du template si elle en suit un vivant (les tierlists générées
// n'ont plus de folderId propre fiable, elles héritent toujours du dossier de leur template), sinon
// son propre folderId. Source unique à utiliser partout au lieu de lire tl.folderId directement.
function _tlEffectiveFolderId(tl) {
  if (!tl) return null;
  if (tl.templateId) {
    const template = tlState.tierlists.find(t => t.id === tl.templateId && t.isTemplate);
    if (template) return template.folderId || null;
  }
  return tl.folderId || null;
}

// Retourne le chemin complet d'un dossier ("Racine \ Enfant \ Petit-enfant")
function _tlFolderPath(folderId) {
  const chain = [];
  let current = (tlState.folders || []).find(f => f.id === folderId);
  while (current) {
    chain.unshift(current.name);
    current = current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  }
  return chain.join(' \\ ');
}

// Préfixe de chemin affiché avant le nom de la tierlist : dossiers \ (template) — même logique que
// le préfixe du titre dans l'éditeur (tlRender).
// Retourne '' si la tierlist est à la racine (pas de dossier, pas de template).
function _tlTitlePathPrefix(tl) {
  const parts = [];
  const folderPath = _tlFolderPath(_tlEffectiveFolderId(tl));
  if (folderPath) parts.push(folderPath);
  if (tl.templateId) {
    const template = tlState.tierlists.find(t => t.id === tl.templateId && t.isTemplate);
    if (template) parts.push(template.name);
  }
  return parts.join(' \\ ');
}

// Chemin complet affiché en titre : dossiers \ (template \) nom de la tierlist.
function _tlFullTitlePath(tl) {
  const prefix = _tlTitlePathPrefix(tl);
  return prefix ? prefix + ' \\ ' + tl.name : tl.name;
}

// Chemin commun affiché en mode comparaison : toujours le chemin jusqu'au template (dossiers \
// template), jamais le nom propre d'un membre — qu'il y ait 1 ou plusieurs listes sélectionnées.
// ex. "Miss Univers \ 2026 \ Brésil (template)", que la comparaison montre Jérôme, Adrien, ou les deux.
function _tlCommonTitlePath(tls) {
  const prefix = _tlTitlePathPrefix(tls[0]);
  return prefix || tls.map(_tlFullTitlePath).join(' vs ');
}

// Retourne tous les ids descendants d'un dossier (récursif)
function _tlGetDescendantIds(id) {
  const children = (tlState.folders || []).filter(f => f.parentId === id);
  const ids = children.map(f => f.id);
  children.forEach(f => { ids.push(..._tlGetDescendantIds(f.id)); });
  return ids;
}

function tlCreateFolder(name, parentId, numbering = null) {
  if (!tlState.folders) tlState.folders = [];
  const folder = tlDefaultFolder(name, parentId || null, numbering);
  tlState.folders.push(folder);
  if (parentId) { _tlUnarchiveFolderChain(parentId); tlTouchFolderChain(parentId); } // créer dans un dossier archivé le désarchive
  tlSave(); // dossier seul : index-only
  tlRender();
}

function tlRenameFolder(id, newName) {
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (folder && newName.trim()) { folder.name = newName.trim(); tlTouchFolderChain(id); }
  tlSave(); // dossier seul : index-only
  tlRender();
}

function tlMoveFolderToParent(id, newParentId) {
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (!folder) return;
  // Interdire de mettre un dossier dans lui-même ou dans un de ses descendants
  if (newParentId && (newParentId === id || _tlGetDescendantIds(id).includes(newParentId))) return;
  folder.parentId = newParentId || null;
  _tlUnarchiveFolderChain(newParentId); // déplacer dans un dossier archivé le désarchive
  tlSave(); // dossier seul : index-only
  tlRender();
}

// Duplique un dossier et tout son contenu (récursif) : sous-dossiers, tierlists, templates avec leurs
// tierlists générées (repointées vers le template dupliqué, jamais vers l'original). Chaque tierlist/
// template copié obtient un nouvel id et de nouveaux ids d'image (même remap que tlCopy), pour rester
// totalement indépendant de l'original.
function _tlDuplicateTierlistDeep(src, folderId, templateIdOverride) {
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = uid();
  copy.name = src.name + ' (copie)';
  copy.archived = false;
  copy.softArchived = false;
  // Une tierlist générée (templateIdOverride défini) n'a pas de folderId propre : elle suit son template copié.
  if (templateIdOverride !== undefined) { copy.templateId = templateIdOverride; delete copy.folderId; }
  else copy.folderId = folderId;
  const idMap = {};
  copy.images = (copy.images || []).map(img => {
    const newId = uid();
    idMap[img.id] = newId;
    return { ...img, id: newId };
  });
  copy.tiers = (copy.tiers || []).map(t => ({
    ...t,
    id: uid(),
    items: t.items.map(oid => idMap[oid] || oid),
  }));
  copy.unplaced = (copy.unplaced || []).map(oid => idMap[oid] || oid);
  tlState.tierlists.push(copy);
  return copy;
}

// explicitNumbering : numérotation déjà choisie par l'utilisateur pour le dossier racine dupliqué
// (prioritaire sur l'auto-incrément) — ne s'applique qu'au dossier racine, pas aux sous-dossiers
// récursifs qui gardent leur propre auto-incrément.
// async : résout TOUS les groupes source touchés (récursif, dossier + sous-dossiers — même règle
// multi-groupes que tlDeleteFolder) et les charge une seule fois en tête de fonction, avant
// cloneRecursive — pas à chaque récursion (cf. plan §5 point 3).
async function tlDuplicateFolder(id, newParentId, explicitNumbering) {
  if (!(tlState.folders || []).some(f => f.id === id)) return;
  if (!tlState.folders) tlState.folders = [];

  const allSrcFolderIds = [id, ..._tlGetDescendantIds(id)];
  const srcTierlists = tlState.tierlists.filter(t => !t.archived && (allSrcFolderIds.includes(t.folderId) || (t.templateId && allSrcFolderIds.includes(_tlEffectiveFolderId(t)))));
  await _tlEnsureGroupsLoaded(srcTierlists.map(t => _tlGroupRoot(t).id));
  // Re-résoudre après l'await (cf. commentaire équivalent dans tlCopy/tlDelete).
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (!folder) return;

  const newGroupRootIds = [];
  const cloneRecursive = (srcFolder, targetParentId, forcedNumbering) => {
    let newName = srcFolder.name;
    let newNumbering = null;
    if (forcedNumbering !== undefined) {
      newNumbering = forcedNumbering;
      newName = newNumbering ? formatNumberedFolderName(newNumbering) : srcFolder.name;
    } else if (srcFolder.numbering) {
      const siblings = (tlState.folders || []).filter(f => !f.archived && (f.parentId || null) === (targetParentId || null));
      newNumbering = { ...srcFolder.numbering, number: _nextFolderNumber(siblings, srcFolder.numbering.type) };
      newName = formatNumberedFolderName(newNumbering);
    }
    const newFolder = tlDefaultFolder(newName, targetParentId, newNumbering);
    tlState.folders.push(newFolder);

    // Templates + leurs tierlists générées (repointées vers la copie du template)
    const templates = tlState.tierlists.filter(t => !t.archived && t.folderId === srcFolder.id && t.isTemplate);
    templates.forEach(tpl => {
      const tplCopy = _tlDuplicateTierlistDeep(tpl, newFolder.id);
      newGroupRootIds.push(tplCopy.id); // le template copié est la nouvelle root de ce groupe
      const generated = tlState.tierlists.filter(t => !t.archived && t.templateId === tpl.id);
      generated.forEach(gen => _tlDuplicateTierlistDeep(gen, newFolder.id, tplCopy.id));
    });

    // Tierlists normales (ni template, ni générées depuis un template déjà traité ci-dessus)
    const plain = tlState.tierlists.filter(t => !t.archived && t.folderId === srcFolder.id && !t.isTemplate && !t.templateId);
    plain.forEach(tl => { const copy = _tlDuplicateTierlistDeep(tl, newFolder.id); newGroupRootIds.push(copy.id); });

    // Sous-dossiers
    (tlState.folders || []).filter(f => !f.archived && f.parentId === srcFolder.id && f.id !== newFolder.id)
      .forEach(sub => cloneRecursive(sub, newFolder.id));

    return newFolder;
  };

  const result = cloneRecursive(folder, newParentId !== undefined ? newParentId : (folder.parentId || null), explicitNumbering);
  _tlUnarchiveFolderChain(result.parentId); // dupliquer dans un dossier archivé le désarchive
  // Groupes AVANT index (cf. commentaire tlSave) : sinon l'index republié référence des
  // groupRootId dont tierlist/data/<id> n'existe pas encore, risquant un chargement à vide.
  newGroupRootIds.forEach(id => { _tlLoadedGroups.set(id, 'loaded'); tlSaveGroup(id); });
  tlSave();
  tlRender();
  return result;
}

// ── Corbeille (chargée à la demande, jamais de listener permanent — cf _dbTierlistTrash.once) ──
// tlSaveTrash() fait un .set() qui REMPLACE tout le noeud tierlist/trash : sans garantie que
// tlState.trash reflète l'état distant le plus récent, une suppression effectuée sans avoir jamais
// chargé la corbeille dans cette session écraserait silencieusement le contenu déjà présent sur
// Firebase. _tlEnsureTrashLoaded() est donc appelée avant TOUTE écriture (push/restore/empty), pas
// seulement à l'ouverture de la modale — .once() no-op si déjà chargée cette session.
let _tlTrashLoaded = false;
let _tlTrashLoadPromise = null;
function _tlEnsureTrashLoaded() {
  if (_tlTrashLoaded) return Promise.resolve();
  if (_tlTrashLoadPromise) return _tlTrashLoadPromise;
  _tlTrashLoadPromise = _dbTierlistTrash.once('value').then(snapshot => {
    const val = snapshot.val();
    tlState.trash = Array.isArray(val) ? val : (val ? Object.values(val) : []);
    _tlTrashLoaded = true;
    _tlTrashLoadPromise = null;
  }).catch(e => { console.warn('TL trash load error:', e); _tlTrashLoadPromise = null; });
  return _tlTrashLoadPromise;
}

async function tlTrashPush(entry) {
  await _tlEnsureTrashLoaded();
  if (!tlState.trash) tlState.trash = [];
  tlState.trash.push({ ...entry, deletedAt: Date.now() });
}

// async : pas besoin de charger pour LIRE (entry.data est déjà un snapshot complet, capturé à la
// suppression), mais le(s) groupRootId restauré(s) (un dossier en corbeille peut cascader sur
// plusieurs groupes) doivent être chargés avant d'écrire — pour fusionner proprement si le groupe
// existe déjà partiellement en mémoire (ex. un template restauré séparément avant ses tierlists
// générées) plutôt que d'écraser silencieusement (cf. plan §5 point 2).
async function tlTrashRestore(idx) {
  await _tlEnsureTrashLoaded();
  if (!tlState.trash) return;
  const entry = tlState.trash[idx];
  if (!entry) return;
  const restoredTierlists = entry.type === 'folder' ? (entry.data._tierlists || []) : (entry.type === 'tierlist' ? [entry.data] : []);
  // Résolution du groupRootId de chaque tierlist restaurée à partir de ses propres champs (isTemplate/
  // templateId) — mêmes règles que _tlGroupRoot, mais sur le lot restauré (pas encore dans tlState).
  const localGroupRoot = tl => {
    if (tl.isTemplate) return tl;
    if (tl.templateId) {
      const t = restoredTierlists.find(x => x.id === tl.templateId && x.isTemplate) || tlState.tierlists.find(x => x.id === tl.templateId && x.isTemplate);
      if (t) return t;
    }
    return tl;
  };
  const groupRootIds = [...new Set(restoredTierlists.map(tl => localGroupRoot(tl).id))];
  await _tlEnsureGroupsLoaded(groupRootIds);

  tlState.trash.splice(idx, 1);
  if (entry.type === 'folder') {
    if (!tlState.folders) tlState.folders = [];
    tlState.folders.push(entry.data);
    (entry.data._tierlists || []).forEach(tl => { delete tl._tierlists; tlState.tierlists.push(tl); });
    delete entry.data._tierlists;
  } else if (entry.type === 'tierlist') {
    tlState.tierlists.push(entry.data);
  }
  // Groupes AVANT index (cf. commentaire tlSave) : sinon l'index republié référence des
  // groupRootId dont tierlist/data/<id> ne porte pas encore les données restaurées.
  groupRootIds.forEach(id => { _tlLoadedGroups.set(id, 'loaded'); tlSaveGroup(id); });
  tlSave();
  tlSaveTrash();
  tlRender();
  tlRenderTrashList();
}

function tlTrashEmpty() {
  tlState.trash = [];
  tlSaveTrash();
}

// async : un dossier peut contenir plusieurs groupes distincts (confirmé) — tous les groupRootId
// concernés (templates + tierlists libres du dossier et sous-dossiers) sont résolus depuis l'index
// seul (déjà en mémoire), puis chargés d'un coup avant la construction de cascaded/directTierlists,
// pour que les entrées de corbeille capturent les vraies données (cf. plan §5 point 1).
async function tlDeleteFolder(id) {
  const allIds = [id, ..._tlGetDescendantIds(id)];
  const concernedTierlists = tlState.tierlists.filter(tl => allIds.includes(tl.folderId) || (tl.templateId && allIds.includes(_tlEffectiveFolderId(tl))));
  const groupRootIds = concernedTierlists.map(tl => _tlGroupRoot(tl).id);
  await _tlEnsureGroupsLoaded(groupRootIds);
  // Re-résoudre après l'await (cf. commentaire équivalent dans tlCopy/tlDelete) : tlState.folders/
  // tierlists peuvent avoir été remplacés par de nouvelles instances entre-temps.
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (folder && folder.parentId) tlTouchFolderChain(folder.parentId);
  if (folder) {
    // Le dossier emporte avec lui les tierlists/templates directement rangés dedans (avec leurs tierlists
    // générées en cascade si c'est un template), pour permettre une restauration cohérente depuis la corbeille.
    const directTierlists = tlState.tierlists.filter(tl => tl.folderId === id);
    const cascaded = [];
    directTierlists.forEach(tl => {
      cascaded.push(tl);
      if (tl.isTemplate) cascaded.push(...tlState.tierlists.filter(t => t.templateId === tl.id));
    });
    const cascadedIds = new Set(cascaded.map(t => t.id));
    tlState.tierlists = tlState.tierlists.filter(t => !cascadedIds.has(t.id));
    await tlTrashPush({ type: 'folder', data: { ...folder, _tierlists: cascaded } });
    if (cascadedIds.has(_tlLocalActiveTierlistId)) {
      const remaining = tlState.tierlists.filter(t => !t.archived);
      _tlLocalActiveTierlistId = remaining.length > 0 ? remaining[0].id : null;
      _tlLocalNoSelection = false;
      saveUserPrefs({ tlActiveTierlistId: _tlLocalActiveTierlistId, tlNoSelection: false });
    }
    if (cascadedIds.has(state.currentEventTierlistId)) {
      state.currentEventTierlistId = null;
      _bingoSaveIndex(); // currentEventTierlistId vit dans state (bingo), champ d'index pur
    }
  }
  // Détacher les tierlists des sous-dossiers supprimés (non capturés dans l'entrée de corbeille du dossier racine)
  (tlState.tierlists || []).forEach(tl => { if (allIds.includes(tl.folderId)) tl.folderId = null; });
  tlState.folders = (tlState.folders || []).filter(f => !allIds.includes(f.id));
  // Ne PAS toucher à tierlist/data/<groupRootId> des groupes supprimés — la corbeille porte déjà tout
  // le contenu nécessaire en snapshot JS (cf. tlDelete, même principe, plan §6).
  tlSave();
  tlSaveTrash();
  tlRender();
  tlRenderTrashList();
}

function tlMoveTierlistToFolder(tlId, folderId) {
  const tl = tlState.tierlists.find(t => t.id === tlId);
  if (!tl) return;
  // Une tierlist rattachée à un template vivant suit toujours son dossier — on déplace le template à sa place.
  if (_tlHasLiveTemplate(tl)) {
    tlMoveTierlistToFolder(tl.templateId, folderId);
    return;
  }
  const oldFolderId = tl.folderId;
  tl.folderId = folderId || null;
  _tlUnarchiveFolderChain(folderId); // déplacer dans un dossier archivé le désarchive
  tlTouchFolderChain(oldFolderId);
  tlTouchFolderChain(folderId);
  // Force l'ouverture du dossier cible pour que l'élément déplacé (notamment un groupe template) reste visible
  if (folderId) sessionStorage.setItem('tl_folder_open_' + folderId, '1');
  if (tl.isTemplate) sessionStorage.setItem('tl_tplgroup_open_' + tl.id, '1');
  tlSave(); // déplacement dossier : champ folderId (index) seul, groupe inchangé
  tlRender();
}

// ── Archives Tier List (templates et dossiers, 2026-11-30) : même fonctionnement que les archives Bingo
// (cf archiveFolder). Champ SÉPARÉ `softArchived` (index) : le champ historique `archived` veut dire
// « caché et inaccessible » (anciens tiroirs Archives) et reste filtré partout — ne jamais les confondre.
// Un élément softArchived reste affiché (en grisé), ouvrable, et n'apparaît plus dans "Templates à venir".

// Désarchive un dossier et tous ses dossiers parents (pas son contenu). N'écrit rien.
function _tlUnarchiveFolderChain(folderId) {
  let current = folderId ? (tlState.folders || []).find(f => f.id === folderId) : null;
  while (current) {
    current.softArchived = false;
    current = current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  }
}

// Archiver un template retire la soirée en cours s'il l'était ; désarchiver = lui + ses dossiers parents.
function tlToggleArchiveTemplate(id) {
  const tpl = tlState.tierlists.find(t => t.id === id);
  if (!tpl) return;
  if (tpl.softArchived) {
    tpl.softArchived = false;
    _tlUnarchiveFolderChain(tpl.folderId);
  } else {
    tpl.softArchived = true;
    _tlClearCurrentEventIfArchived();
  }
  tlSave(); // index seul
  tlRender();
}

// Archiver un dossier archive tout son contenu (sous-dossiers + templates, récursif) ; désarchiver =
// lui + ses parents, pas son contenu (comme Bingo). Les listes libres (sans template) ne sont pas touchées.
function tlToggleArchiveFolder(id) {
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (!folder) return;
  if (folder.softArchived) {
    _tlUnarchiveFolderChain(id);
  } else {
    const ids = new Set([id, ..._tlGetDescendantIds(id)]);
    (tlState.folders || []).forEach(f => { if (ids.has(f.id)) f.softArchived = true; });
    tlState.tierlists.forEach(t => { if (t.isTemplate && ids.has(t.folderId)) t.softArchived = true; });
    _tlClearCurrentEventIfArchived();
  }
  tlSave(); // index seul
  tlRender();
}

// Soirée en cours = un template (ou une liste) dont le groupe vient d'être archivé → retirée.
function _tlClearCurrentEventIfArchived() {
  const ce = state.currentEventTierlistId ? tlState.tierlists.find(t => t.id === state.currentEventTierlistId) : null;
  if (!ce || !_tlGroupRoot(ce).softArchived) return;
  state.currentEventTierlistId = null;
  _bingoSaveIndex(); // currentEventTierlistId vit dans state (bingo)
  renderCurrentEventButton();
  _homeRenderHero();
}

// Archivage automatique PERMANENT (comme _bingoAutoArchiveFolders) : tout dossier dont aucun élément
// (sous-dossier, template, liste libre) n'est non archivé — vide compris — est archivé, en remontant.
// Les éléments à l'ancien `archived` (cachés) sont ignorés. Appelé avant chaque écriture de l'index
// (tlSaveIndex) et à sa réception (réécrit si réparé). N'écrit rien. Renvoie true si changé.
function _tlAutoArchiveFolders() {
  const folders = (tlState.folders || []).filter(f => !f.archived);
  let changed = false;
  const visit = f => {
    const subs = folders.filter(c => c.parentId === f.id);
    subs.forEach(visit);
    if (f.softArchived) return;
    const items = tlState.tierlists.filter(t => !t.archived && t.folderId === f.id && (t.isTemplate || !_tlHasLiveTemplate(t)));
    if (subs.every(c => c.softArchived) && items.every(t => t.softArchived)) { f.softArchived = true; changed = true; }
  };
  folders.filter(f => !f.parentId || !folders.some(p => p.id === f.parentId)).forEach(visit);
  return changed;
}

// ── DOM refs ──────────────────────────────────────────────────────────────────
const tlModalNewFolderSelect = document.getElementById('tl-modal-new-folder-select');
const tlList              = document.getElementById('tl-list');
const tlEmptyState        = document.getElementById('tl-empty-state');
const tlEditor            = document.getElementById('tl-editor');
const tlEditorBody        = document.getElementById('tl-editor-body');
const tlShowLabelsToggle  = document.getElementById('tl-show-labels-toggle');
const tlUnplacedShowLabelsToggle = document.getElementById('tl-unplaced-show-labels-toggle');

function _tlEyeToggleHtml(shown) {
  return `<i data-lucide="${shown ? 'eye-off' : 'eye'}"></i> Noms`;
}
function _tlUpdateShowLabelsBtn(showLabels) {
  tlShowLabelsToggle.innerHTML = _tlEyeToggleHtml(showLabels);
  tlShowLabelsToggle.classList.toggle('active', !!showLabels);
  if (window.lucide) lucide.createIcons({ root: tlShowLabelsToggle });
  const compareToggle = document.getElementById('tl-compare-show-labels-toggle');
  if (compareToggle) {
    compareToggle.innerHTML = _tlEyeToggleHtml(showLabels);
    compareToggle.classList.toggle('active', !!showLabels);
    if (window.lucide) lucide.createIcons({ root: compareToggle });
  }
}
function _tlUpdateUnplacedShowLabelsBtn(showLabels) {
  if (!tlUnplacedShowLabelsToggle) return;
  tlUnplacedShowLabelsToggle.innerHTML = _tlEyeToggleHtml(showLabels);
  tlUnplacedShowLabelsToggle.classList.toggle('active', !!showLabels);
  if (window.lucide) lucide.createIcons({ root: tlUnplacedShowLabelsToggle });
}
const tlImgSizeSlider     = document.getElementById('tl-img-size-slider');
const tlUnplacedImgSizeSlider = document.getElementById('tl-unplaced-img-size-slider');
const tlBtnAddTier        = document.getElementById('tl-btn-add-tier');
const tlBtnUndo           = document.getElementById('tl-btn-undo');
const tlBtnReset          = document.getElementById('tl-btn-reset');
const tlFileInput         = document.getElementById('tl-file-input');
const tlTiersZone         = document.getElementById('tl-tiers-zone');
const tlUnplacedZone      = document.getElementById('tl-unplaced-zone');
const tlUnplacedCount     = document.getElementById('tl-unplaced-count');
const tlUnplacedSortBtn   = document.getElementById('tl-unplaced-sort-btn');
const tlBtnAddImage       = document.getElementById('tl-btn-add-image');
const tlAddTextInput      = document.getElementById('tl-add-text-input');
const tlControlPanel      = document.getElementById('tl-control-panel');

// Fallback dragover sur le conteneur de tiers lui-même : ses zones de padding/marges entre tiers
// ne sont couvertes par aucun listener dragover enfant (.tl-tier-wrap / .tl-tier-images), donc le
// navigateur y affiche son icône "interdit" faute de preventDefault() — d'où l'impression que le
// curseur "change" dès qu'on quitte un tier pendant un drag.
tlTiersZone.addEventListener('dragover', e => { if (tlDragImgId) e.preventDefault(); });

// Auto-scroll pendant un drag&drop : le navigateur ne scrolle jamais automatiquement une zone
// en overflow pendant un dragover natif — sans ça, impossible de déposer une image hors de la
// portion actuellement visible de .tl-tiers-zone (scroll interne) ou de la page (scroll de fenêtre).
// Boucle rAF à vitesse progressive (douce près du seuil, jusqu'à TL_AUTOSCROLL_MAX_SPEED collé au
// bord) plutôt qu'un saut fixe par événement dragover (qui arrive en rafale et donnait un scroll saccadé).
const TL_AUTOSCROLL_EDGE = 70;
const TL_AUTOSCROLL_MAX_SPEED = 6;
let _tlAutoScrollDir = 0; // -1 haut, 0 aucun, 1 bas
let _tlAutoScrollTarget = null;
let _tlAutoScrollStrength = 0;
let _tlAutoScrollRafId = null;

function _tlAutoScrollStep() {
  if (_tlAutoScrollDir !== 0 && _tlAutoScrollTarget) {
    const amount = _tlAutoScrollDir * TL_AUTOSCROLL_MAX_SPEED * _tlAutoScrollStrength;
    if (_tlAutoScrollTarget === window) window.scrollBy(0, amount);
    else _tlAutoScrollTarget.scrollTop += amount;
    // Le scroll décale la position écran de toutes les cartes : le cache de rects devient obsolète.
    _tlInvalidateDropRectsCache();
    _tlAutoScrollRafId = requestAnimationFrame(_tlAutoScrollStep);
  } else {
    _tlAutoScrollRafId = null;
  }
}

function _tlSetAutoScroll(target, dir, strength) {
  _tlAutoScrollTarget = target;
  _tlAutoScrollDir = dir;
  _tlAutoScrollStrength = strength;
  if (dir !== 0 && _tlAutoScrollRafId === null) _tlAutoScrollRafId = requestAnimationFrame(_tlAutoScrollStep);
}

document.addEventListener('dragover', e => {
  if (tlTiersZone && tlTiersZone.contains(e.target)) {
    const rect = tlTiersZone.getBoundingClientRect();
    const distTop = e.clientY - rect.top;
    const distBottom = rect.bottom - e.clientY;
    if (distTop < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(tlTiersZone, -1, 1 - Math.max(distTop, 0) / TL_AUTOSCROLL_EDGE); return; }
    if (distBottom < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(tlTiersZone, 1, 1 - Math.max(distBottom, 0) / TL_AUTOSCROLL_EDGE); return; }
    _tlSetAutoScroll(null, 0, 0);
    return;
  }
  // Mode comparaison : chaque colonne a son propre scroll interne indépendant (pas de scroll de
  // fenêtre possible, .main est en overflow:hidden) — il faut cibler la colonne sous le curseur.
  const compareCol = e.target.closest && e.target.closest('.tl-compare-column');
  if (compareCol) {
    const rect = compareCol.getBoundingClientRect();
    const distTop = e.clientY - rect.top;
    const distBottom = rect.bottom - e.clientY;
    if (distTop < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(compareCol, -1, 1 - Math.max(distTop, 0) / TL_AUTOSCROLL_EDGE); return; }
    if (distBottom < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(compareCol, 1, 1 - Math.max(distBottom, 0) / TL_AUTOSCROLL_EDGE); return; }
    _tlSetAutoScroll(null, 0, 0);
    return;
  }
  const distTop = e.clientY;
  const distBottom = window.innerHeight - e.clientY;
  if (distTop < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(window, -1, 1 - Math.max(distTop, 0) / TL_AUTOSCROLL_EDGE); return; }
  if (distBottom < TL_AUTOSCROLL_EDGE) { _tlSetAutoScroll(window, 1, 1 - Math.max(distBottom, 0) / TL_AUTOSCROLL_EDGE); return; }
  _tlSetAutoScroll(null, 0, 0);
}, true);
document.addEventListener('dragend', () => { _tlSetAutoScroll(null, 0, 0); _tlInvalidateDropRectsCache(); });
document.addEventListener('drop', () => { _tlSetAutoScroll(null, 0, 0); _tlInvalidateDropRectsCache(); });


// Modals
const tlModalNew          = document.getElementById('tl-modal-new');
const tlModalNewTitle     = document.getElementById('tl-modal-new-title');
const tlModalNewInput     = document.getElementById('tl-modal-new-input');
const tlModalNewConfirm   = document.getElementById('tl-modal-new-confirm');

const tlModalTier         = document.getElementById('tl-modal-tier');
const tlModalTierLabel    = document.getElementById('tl-modal-tier-label');
const tlModalTierColor    = buildColorPicker(); // "Autre" (sélecteur maison, mêmes .value/'input' que l'ancien <input type="color">)
tlModalTier.querySelector('.tl-color-picker').appendChild(tlModalTierColor);
const tlModalTierConfirm  = document.getElementById('tl-modal-tier-confirm');

const tlModalTrash          = document.getElementById('tl-modal-trash');
const tlTrashList            = document.getElementById('tl-trash-list');
const tlTrashEmptyConfirmInline = document.getElementById('tl-trash-empty-confirm-inline');

const tlModalImgName      = document.getElementById('tl-modal-imgname');
const tlModalImgNameInput = document.getElementById('tl-modal-imgname-input');
const tlModalImgNameConfirm = document.getElementById('tl-modal-imgname-confirm');

// (tl-modal-manage remplacé par menus contextuels dynamiques)

// ── Drag state ────────────────────────────────────────────────────────────────
let tlDragImgId = null;

// Cache des rects de cartes pendant un drag : getBoundingClientRect() sur chaque carte à CHAQUE
// dragover (déclenché des dizaines de fois/seconde) cause un lag visible sur PC faible (reflow forcé
// répété). Le layout d'une zone ne change que quand le placeholder y est réellement (ré)inséré à une
// position différente — donc on ne recalcule les rects qu'à ce moment-là, pas à chaque pixel de survol.
let _tlDropRectsCache = null; // { zone, cards, rects: WeakMap<card, rect> }
function _tlInvalidateDropRectsCache() { _tlDropRectsCache = null; }

// ── Sélection image (pour suppression au clavier) ──────────────────────────────
let _tlSelectedImgId = null;

// Plafonne .tl-layout à l'espace réellement visible sous sa position actuelle,
// mesuré dynamiquement — au lieu d'un calc(100vh - Npx) fixe qui suppose une hauteur
// de header/control-panel constante. Même piège que côté Bingo (_adjustBingoGridSizes) :
// un magic number déconnecté du DOM réel sous-estime l'espace pris par le padding-bottom
// de .main et laisse un débordement de quelques pixels indépendant de la résolution.
function _adjustTlLayoutHeight() {
  const layout = document.querySelector('.tl-layout');
  if (!layout || layout.offsetParent === null) return;
  const main = document.querySelector('.main');
  const mainPaddingBottom = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
  const top = layout.getBoundingClientRect().top;
  const h = Math.max(120, window.innerHeight - top - mainPaddingBottom);
  layout.style.height = h + 'px';
}
window.addEventListener('resize', () => {
  if (document.getElementById('page-tierlist').classList.contains('active')) _adjustTlLayoutHeight();
});

// ── Rendu principal ───────────────────────────────────────────────────────────
// Rendu Tier List seulement si sa page est affichée (le mode comparaison y bascule
// aussi via _switchPage). Sinon seul le bouton "soirée en cours", visible sur toutes les pages et qui
// peut porter le nom d'une liste, est rafraîchi ; _switchPage refait un tlRender() complet en arrivant
// sur Tier List. Évite de reconstruire toute la Tier List cachée (images comprises) à chaque case
// cochée ou image déplacée par un autre utilisateur.
function _tlRenderIfVisible() {
  if (_currentPage === 'tierlist') { tlRender(); return; }
  _tlRenderDeferred = true;
  renderCurrentEventButton();
}

// Empreinte de ce que l'éditeur affiche et qui vient de l'index (liste affichée, son groupe, ses
// réglages partagés) — identique avant/après un snapshot d'index ⇒ tiers et non-placés inchangés.
// null = cas non couvert (autre page, comparaison, pas de liste chargée) → rendu complet.
function _tlEditorViewKey() {
  if (_currentPage !== 'tierlist' || _compareTierlistIds.length >= 2 || document.body.classList.contains('compare-tierlist-mode')) return null;
  const tl = tlActiveTierlist();
  if (!tl || tl.archived) return null;
  const root = _tlGroupRoot(tl);
  if (_tlLoadedGroups.get(root.id) !== 'loaded') return null;
  return JSON.stringify([tl.id, !!tl.isTemplate, tl.templateId || null, tl.showLabels, tl.imgSize, root.id, root.maxImagesOverride || 0]);
}

// tlRender() sans les tiers ni les non-placés : seulement les boutons autour (chemin, liste,
// soirée en cours, annuler) — ne touche jamais un renommage en cours ni un glisser-déposer.
function _tlRenderChromeOnly() {
  _tlRenderDeferred = false;
  tlUpdateUndoBtn();
  tlRenderList();
  renderCurrentEventButton();
  tlRenderGroupPanel(tlActiveTierlist());
  requestAnimationFrame(_adjustTlLayoutHeight);
}

// Icônes de fin de tlRender(). Lucide garde data-lucide sur le <svg> qu'il produit : un
// lucide.createIcons() global redessinait donc TOUTES les icônes de l'appli (pages masquées comprises)
// à chaque rendu. Ici : la page Tier List en un appel, puis — même filet que l'ancien appel global —
// toute icône encore non convertie ailleurs (élément [data-lucide] qui n'est pas encore un <svg>).
function _tlRenderIcons() {
  if (!window.lucide) return;
  const page = document.getElementById('page-tierlist');
  if (page) lucide.createIcons({ root: page });
  const pendingParents = new Set();
  document.querySelectorAll('[data-lucide]:not(svg)').forEach(el => { if (el.parentElement) pendingParents.add(el.parentElement); });
  pendingParents.forEach(p => lucide.createIcons({ root: p }));
}

// skipHeightRecalc : true seulement quand l'appelant sait que la position/hauteur de .tl-layout
// n'a pas changé (ex : déplacer une image entre tiers) — évite le reflow synchrone coûteux de
// _adjustTlLayoutHeight() (getBoundingClientRect/getComputedStyle). Par défaut false (comportement
// historique, toujours sûr) : ne jamais passer true si le control-panel au-dessus a pu changer de
// hauteur (changement de dossier/tierlist, ouverture d'options...).
function tlRender(skipHeightRecalc = false) {
  _tlRenderDeferred = false;
  if (!skipHeightRecalc) {
    _adjustTlLayoutHeight();
    requestAnimationFrame(_adjustTlLayoutHeight);
  }
  tlUpdateUndoBtn();
  tlRenderList();
  renderCurrentEventButton();
  const tl = tlActiveTierlist();
  // Le panneau de contrôle (Dossiers + Chemin/Template/Listes du dernier groupe ouvert) reste
  // affiché même sans tierlist/template actif dans le dossier courant — seule la zone éditeur
  // (titre, tiers, cadre Options Liste…) dépend d'une tierlist active.
  tlControlPanel.classList.remove('hidden');
  // Aucune liste affichée (dossier vide ou racine) : ni panneau de contrôle ni cadre, boutons
  // Dossiers / + Dossier / + Template centrés, sous le bouton Chemin (cf .tl-empty-mode en CSS).
  document.getElementById('page-tierlist').classList.toggle('tl-empty-mode', !tl || !!tl.archived);
  // Diaporama : propre à UNE liste — changer de liste, passer sur un template ou n'avoir plus
  // de liste affichée (comparaison comprise) le quitte.
  if (_tlSlideshowTlId && (!tl || tl.archived || tl.isTemplate || tl.id !== _tlSlideshowTlId)) _tlResetSlideshowState();
  // Comparaison : changer de liste DANS le groupe comparé la garde ; afficher autre chose (autre
  // groupe/dossier, rien) repasse en Classique.
  if (document.body.classList.contains('compare-tierlist-mode')) {
    const cmpFirst = (_tlCompareGroupMembers || [])[0];
    const root = tl && !tl.archived ? _tlGroupRoot(tl) : null;
    if (!root || !cmpFirst || _tlGroupRoot(cmpFirst)?.id !== root.id) _exitCompareTierlistMode();
  }
  // Comparaison toujours active : colonnes redessinées (modif locale ou d'un autre utilisateur).
  if (document.body.classList.contains('compare-tierlist-mode')) _tlRefreshCompareView();
  _tlUpdateModeBtn();
  if (!tl || tl.archived) {
    tlEditor.classList.add('hidden');
    tlRenderGroupPanel(null);
    const tlListOptionsFrameEmpty = document.getElementById('tl-list-options-frame');
    if (tlListOptionsFrameEmpty) tlListOptionsFrameEmpty.classList.add('hidden');
    if (tlBtnAddTier) tlBtnAddTier.classList.add('hidden');
    if (tlBtnToggleUnplaced) tlBtnToggleUnplaced.classList.add('hidden');
    const activeFolder = _tlLocalActiveFolderId
      ? (tlState.folders || []).find(f => f.id === _tlLocalActiveFolderId && !f.archived)
      : null;
    if (activeFolder && _tlFolderIsEmpty(activeFolder)) {
      tlEmptyState.classList.add('hidden');
      _tlRenderFolderEmptyState(activeFolder);
    } else {
      _tlHideFolderEmptyState();
      tlEmptyState.classList.remove('hidden');
    }
    _tlRenderIcons();
    return;
  }
  _tlHideFolderEmptyState();
  tlEmptyState.classList.add('hidden');
  tlEditor.classList.remove('hidden');
  tlEditorBody.classList.toggle('tl-editor-body--template', !!tl.isTemplate);
  const tlBtnExportImages = document.getElementById('tl-btn-export-images');
  if (tlBtnExportImages) tlBtnExportImages.classList.toggle('hidden', !tl.isTemplate);
  const tlListOptionsFrame = document.getElementById('tl-list-options-frame');
  if (tlListOptionsFrame) tlListOptionsFrame.classList.toggle('hidden', !!tl.isTemplate);
  if (tlBtnAddTier) tlBtnAddTier.classList.remove('hidden');
  // Template : tiers sans éléments → recherche masquée, sauf en Comparaison (accessible depuis un template), cf style.css
  document.getElementById('tl-tier-search')?.classList.toggle('tl-on-template', !!tl.isTemplate);
  if (tlBtnToggleUnplaced) {
    tlBtnToggleUnplaced.classList.toggle('hidden', !!tl.isTemplate);
    tlEditorBody.classList.toggle('tl-unplaced-hidden', !tl.isTemplate && _tlLocalUnplacedHidden);
    _tlUpdateToggleUnplacedBtn();
  }
  tlRenderGroupPanel(tl);

  // Prefs d'affichage : version locale si disponible, sinon valeur de la tierlist
  const showLabels = _tlLocalShowLabels !== null ? _tlLocalShowLabels : !!tl.showLabels;
  const unplacedShowLabels = _tlLocalUnplacedShowLabels !== null ? _tlLocalUnplacedShowLabels : !!tl.showLabels;
  const imgSize    = _tlLocalImgSize    !== null ? _tlLocalImgSize    : _tlClampImgSize(tl.imgSize);
  const unplacedImgSize = _tlLocalUnplacedImgSize !== null ? _tlLocalUnplacedImgSize : _tlClampImgSize(tl.imgSize);
  _tlUpdateShowLabelsBtn(showLabels);
  _tlUpdateUnplacedShowLabelsBtn(unplacedShowLabels);
  tlImgSizeSlider.value      = imgSize;
  if (tlUnplacedImgSizeSlider) tlUnplacedImgSizeSlider.value = unplacedImgSize;

  tlRenderTiers(tl);
  tlRenderUnplaced(tl);
  if (_tlSlideshowTlId) _tlRenderSlideshow(tl);
  _tlRenderIcons();
}

// Contexte du panneau Chemin/Template/Listes : toujours basé sur le DOSSIER actif (pas sur la
// dernière tierlist sélectionnée), pour que naviguer via le menu Chemin mette immédiatement à jour
// les boutons Template/Listes vers ce qui existe réellement dans ce dossier — y compris "aucun
// template ici". folderId vient de la tierlist active si elle existe, sinon du dossier explicitement
// sélectionné (_tlLocalActiveFolderId, mis à jour par _tlGoToFolder).
function _tlActiveGroupContext() {
  const tl = tlActiveTierlist();
  const folderId = tl ? _tlEffectiveFolderId(tl) : _tlLocalActiveFolderId;
  const templatesHere = tlState.tierlists.filter(t => t.isTemplate && !t.archived && (t.folderId || null) === (folderId || null));
  // Le template affiché est celui du groupe de la tierlist active s'il est dans ce dossier,
  // sinon le premier template du dossier (ordre naturel), sinon aucun.
  const tlRoot = tl ? _tlGroupRoot(tl) : null;
  const root = (tlRoot && templatesHere.some(t => t.id === tlRoot.id)) ? tlRoot : (templatesHere[0] || null);
  return { tl, folderId, templatesHere, root };
}

// Panneau de contrôle tier list : bulles des tierlists d'un même groupe (template + générées),
// sélection unique — cliquer une bulle ouvre directement cette tierlist (pas de multi-affichage
// comme pour les grilles bingo, une tier list ne s'affiche jamais qu'une à la fois).
function tlRenderGroupPanel(tl) {
  const { folderId, templatesHere, root: ctxRoot } = _tlActiveGroupContext();
  // Rien d'affiché (dossier ouvert depuis le menu Chemin sans template) : ni template dans le chemin
  // ni bouton Liste, même si le dossier contient des templates.
  const root = tl ? ctxRoot : null;
  // Le chemin affiche les dossiers puis le nom du template sélectionné (plus de bouton "Template"
  // séparé : le menu Chemin liste déjà les templates sous chaque dossier).
  // Racine : pas de texte (icône seule sur le bouton Chemin).
  const folderPath = [_tlFolderPath(folderId), root ? root.name : ''].filter(Boolean).join(' \\ ');

  // Gros bouton Chemin (rangée du haut #tl-hero) : toujours visible, comme le gros Chemin Bingo
  // ("Racine" si aucun dossier). Texte trop long : coupé avec "…" (CSS .bingo-hero-path).
  const tlPathDropdownLabel = document.getElementById('tl-path-dropdown-label');
  if (tlPathDropdownLabel) tlPathDropdownLabel.textContent = folderPath;

  // Gros bouton Liste : seulement s'il y a un template dans ce dossier (sinon il n'aurait rien à lister).
  const tlTierlistBtn = document.getElementById('tl-btn-tierlist-dropdown');
  if (tlTierlistBtn) tlTierlistBtn.classList.toggle('hidden', !root);

  const tlTierlistDropdownLabel = document.getElementById('tl-tierlist-dropdown-label');

  const tlBtnUndoEl = document.getElementById('tl-btn-undo');

  if (!root) {
    // Dossier sans aucun template : Liste caché, Annuler caché.
    if (tlTierlistDropdownLabel) tlTierlistDropdownLabel.textContent = '';
    if (tlBtnUndoEl) tlBtnUndoEl.classList.add('hidden');
    if (window.lucide) lucide.createIcons();
    return;
  }

  if (tlTierlistDropdownLabel) tlTierlistDropdownLabel.textContent = (tl && !tl.isTemplate && tl.templateId === root.id) ? tl.name : (tl && tl.isTemplate ? '(Template)' : '');

  // Annuler n'a de sens que si une tierlist de CE groupe est réellement
  // affichée dans l'éditeur (pas seulement un dossier sélectionné sans tierlist active). Annuler
  // reste visible sur un template comme sur une liste générée (undo agit sur tiers/images des deux).
  const tlIsGroupMember = !!(tl && (tl.id === root.id || tl.templateId === root.id));
  if (tlBtnUndoEl) tlBtnUndoEl.classList.toggle('hidden', !tlIsGroupMember);
  if (window.lucide) lucide.createIcons();
}

// Une tierlist générée n'est "rattachée" à son template que si celui-ci existe encore et n'est pas archivé
function _tlHasLiveTemplate(tl) {
  if (!tl.templateId) return false;
  return tlState.tierlists.some(t => t.id === tl.templateId && t.isTemplate && !t.archived);
}

// Le template est la source de vérité partagée (images, capacité max) de tout son groupe de tierlists générées.
// Contrairement à _tlHasLiveTemplate, on ne filtre pas !archived ici : un template archivé reste la source
// d'images de ses tierlists filles (sinon elles perdraient leurs images à l'archivage du template).
// Les tierlists créées avant l'introduction du système de groupe (sans templateId, ou pointant vers un
// template supprimé) retombent sur leurs propres champs locaux — comportement inchangé pour elles.
function _tlGroupRoot(tl) {
  if (!tl) return null;
  if (tl.isTemplate) return tl;
  if (tl.templateId) {
    const t = tlState.tierlists.find(x => x.id === tl.templateId && x.isTemplate);
    if (t) return t;
  }
  return tl;
}

function _tlGetGroupImages(tl) {
  return _tlGroupRoot(tl).images || [];
}

function _tlGetGroupMaxImages(tl) {
  // Anciens groupes réglés à 50/100 (ancien menu "Max") : relevés au nouveau défaut de 200.
  return Math.min(TL_MAX_IMAGES_CAP, Math.max(TL_MAX_IMAGES, _tlGroupRoot(tl).maxImagesOverride || 0));
}

// Le template lui-même + toutes les tierlists générées à partir de lui
function _tlGetGroupMembers(tl) {
  const root = _tlGroupRoot(tl);
  return tlState.tierlists.filter(t => t.id === root.id || t.templateId === root.id);
}

// ── Chargement à la demande d'un groupe (tierlist/data/<groupRootId>) ────────────────────────
// Décision : une fois chargé, un groupe reste en mémoire pour toute la session (jamais déchargé
// explicitement) — cohérent avec _tlSrcCache qui a déjà cette politique.
const _tlLoadedGroups = new Map();       // groupRootId -> 'loaded'
const _tlGroupLoadPromises = new Map();  // groupRootId -> Promise en cours (dédup des appels concurrents)

async function _tlEnsureGroupLoaded(groupRootId) {
  if (!groupRootId) return null;
  if (_tlLoadedGroups.get(groupRootId) === 'loaded') return tlState.tierlists.find(t => t.id === groupRootId) || null;
  if (_tlGroupLoadPromises.has(groupRootId)) return _tlGroupLoadPromises.get(groupRootId);
  const promise = _dbTierlistData.child(groupRootId).once('value').then(snapshot => {
    const needsSave = _tlMergeGroupDataIntoState(groupRootId, snapshot.val());
    _tlLoadedGroups.set(groupRootId, 'loaded');
    _tlGroupLoadPromises.delete(groupRootId);
    // Persiste les réparations auto (dédup images, purge d'ids fantômes...) faites par
    // _tlNormalizeGroupData — sinon elles ne vivent qu'en mémoire pour cette session et sont
    // refaites (et jetées) à chaque chargement, la corruption restant permanente côté Firebase.
    if (needsSave) tlSaveGroup(groupRootId);
    return tlState.tierlists.find(t => t.id === groupRootId) || null;
  }).catch(e => { console.warn('TL group load error:', e); _tlGroupLoadPromises.delete(groupRootId); throw e; });
  _tlGroupLoadPromises.set(groupRootId, promise);
  return promise;
}

function _tlEnsureGroupsLoaded(groupRootIds) {
  return Promise.all([...new Set(groupRootIds.filter(Boolean))].map(_tlEnsureGroupLoaded));
}

// ── Élément encadré (ex-zone "À placer", refonte 2026-11-19) ──
// Un seul élément par groupe, stocké sur le root (root.toPlaceImgId, nom gardé pour la compat des
// données) : double-clic dans les non-placés d'une liste = cadre blanc autour de cet élément sur
// toutes les listes du groupe (tiers compris), et en tête des non-placés tant qu'il n'y est pas
// placé. Re-double-clic sur l'élément encadré = retire le cadre. Rien sur le template.
function _tlHighlightedImgId(tl) {
  if (!tl || tl.isTemplate) return null;
  return _tlGroupRoot(tl).toPlaceImgId || null;
}

// true si l'élément encadré est placé dans un tier de TOUTES les listes (non archivées) du groupe :
// le cadre passe alors du blanc au vert (classe tl-highlight-done).
function _tlHighlightAllPlaced(tl) {
  const imgId = _tlHighlightedImgId(tl);
  if (!imgId) return false;
  const root = _tlGroupRoot(tl);
  const lists = root.isTemplate
    ? tlState.tierlists.filter(t => !t.isTemplate && t.templateId === root.id && !t.archived)
    : [root];
  return lists.length > 0 && lists.every(l => (l.tiers || []).some(tier => (tier.items || []).includes(imgId)));
}
// Bascule blanc/vert sur les cadres déjà affichés : simple classe, aucun rendu (une action sur une
// autre liste du groupe ne doit jamais redessiner la liste affichée).
function _tlUpdateHighlightDone(tl) {
  const done = _tlHighlightAllPlaced(tl);
  document.querySelectorAll('.tl-img-card--highlight, .tl-slideshow-item--highlight')
    .forEach(el => el.classList.toggle('tl-highlight-done', done));
}

function _tlSetImageToPlace(tl, imgId) {
  if (!tl || tl.isTemplate) return;
  const root = _tlGroupRoot(tl);
  root.toPlaceImgId = root.toPlaceImgId === imgId ? null : imgId;
  // Groupe seul, jamais l'index (cf tlDrop) : le diff de tlSaveGroup n'envoie que toPlaceImgId.
  tlSaveGroup(root.id);
  _tlRefreshHighlight(tl);
}

// Met à jour le cadre sans tlRender() complet : non-placés reconstruits (l'élément encadré passe en
// tête), simple bascule de classe sur les cartes des tiers.
function _tlRefreshHighlight(tl) {
  if (!tl || tl.isTemplate) return;
  const unplacedImgSize = _tlLocalUnplacedImgSize !== null ? _tlLocalUnplacedImgSize : _tlClampImgSize(tl.imgSize);
  _tlFillUnplacedZone(tl, unplacedImgSize);
  if (window.lucide) lucide.createIcons({ root: tlUnplacedZone });
  const hl = _tlHighlightedImgId(tl);
  tlTiersZone.querySelectorAll('.tl-img-card').forEach(card => {
    card.classList.toggle('tl-img-card--highlight', card.dataset.imgId === hl);
  });
  if (_tlSlideshowTlId === tl.id) _tlRenderSlideshow(tl);
  _tlUpdateHighlightDone(tl);
}

// ── Diaporama (liste uniquement, jamais le template) ─────────────────────────
// Un seul élément à la fois, en grand tout à droite, flèches sur les côtés ; cadre Tiers complet à
// gauche (fonctionne comme en Classique, cliquer un tier n'y place rien). Entre les deux : un bouton
// par tier + "Non placé" = y envoyer l'élément (en fin de zone) puis passer au suivant.
// Ordre = UNE boucle : d'abord les non placés (ordre du cadre Non placés, élément encadré en tête),
// puis les placés du meilleur tier au pire ; un élément déjà proposé dans la boucle ne revient pas
// (même changé de zone, non placé gardé compris : rien n'oblige à placer) ; boucle finie = on repart
// du début, ordre ACTUEL. Flèche ← = éléments affichés avant, sans valeur de décision : les éléments
// quittés avec ← reviennent dans l'ordre dès qu'on décide (bouton ou →). Double-clic = cadre blanc.

// Déjà placés, tier par tier du meilleur au pire (état actuel).
function _tlSlideshowPlacedIds(tl) {
  return tl.tiers.flatMap(t => t.items).filter(id => tlFindImage(tl, id));
}

// Non placés dans l'ordre du cadre Non placés (tri personnel, élément encadré en tête — cf _tlFillUnplacedZone).
function _tlSlideshowSortedUnplaced(tl) {
  const ids = _tlGetSortedUnplaced(tl).filter(id => tlFindImage(tl, id));
  const hlId = _tlHighlightedImgId(tl);
  const hlIdx = hlId ? ids.indexOf(hlId) : -1;
  if (hlIdx > 0) { ids.splice(hlIdx, 1); ids.unshift(hlId); }
  return ids;
}

// Élément qui suit curId (null = aucun, on reste). dryRun = juste savoir, sans rien changer (flèche
// grisée, préchargement).
function _tlSlideshowNextId(tl, curId, dryRun) {
  // Premier pas encore proposé dans la boucle : non placés d'abord, puis placés meilleur → pire
  // (non placés seulement avec le bouton "Non placés uniquement").
  const placed = _tlLocalSsUnplacedOnly ? [] : _tlSlideshowPlacedIds(tl);
  const others = _tlSlideshowSortedUnplaced(tl).concat(placed).filter(id => id !== curId);
  const id = others.find(x => !_tlSlideshowSeen.has(x));
  if (id || dryRun) return id || others[0] || null;
  // Boucle finie : on repart du début.
  _tlSlideshowSeen.clear();
  return others[0] || null;
}

// Affiche id : oublie ce qui suivait dans l'historique (après un retour en arrière) et l'y ajoute.
function _tlSlideshowShow(tl, id) {
  _tlSlideshowIds = _tlSlideshowIds.slice(0, _tlSlideshowIdx + 1);
  _tlSlideshowIds.push(id);
  _tlSlideshowIdx = _tlSlideshowIds.length - 1;
  _tlSlideshowSeen.add(id);
}

function _tlStartSlideshow() {
  const tl = tlActiveTierlist();
  if (!tl || tl.archived || tl.isTemplate) return;
  _tlSlideshowTlId = tl.id;
  _tlSlideshowIds = [];
  _tlSlideshowIdx = -1;
  _tlSlideshowSeen.clear();
  // Rangée unique activée en entrant (réglage commun à tous les modes, désactivable ensuite).
  if (!_tlLocalSingleRow) {
    _tlLocalSingleRow = true;
    _tlApplySingleRow();
    saveUserPrefs({ tlSingleRow: true });
  }
  const first = _tlSlideshowNextId(tl, null);
  if (first) _tlSlideshowShow(tl, first);
  _tlSlideshowIdx = Math.max(0, _tlSlideshowIdx);
  document.body.classList.add('tl-slideshow-mode');
  tlEditorBody.classList.add('tl-editor-body--slideshow');
  tlRender();
}

function _tlResetSlideshowState() {
  _tlSlideshowTlId = null;
  _tlSlideshowIds = [];
  _tlSlideshowIdx = 0;
  _tlSlideshowSeen.clear();
  document.body.classList.remove('tl-slideshow-mode');
  tlEditorBody.classList.remove('tl-editor-body--slideshow');
  const stage = document.getElementById('tl-slideshow-stage');
  if (stage) { stage.innerHTML = ''; stage._tlShown = null; }
  const btns = document.getElementById('tl-slideshow-tier-btns');
  if (btns) btns.innerHTML = '';
  _tlSlideshowMarkCard(null); // retire le cadre jaune
}

// Retire de l'historique les éléments supprimés entre-temps (et, avec "Non placés uniquement", ceux
// qui sont placés). Élément affiché retiré (ou rien d'affiché, ex. éléments importés pendant le
// diaporama) : passe au suivant.
function _tlSlideshowSync(tl) {
  const alive = id => {
    const loc = tlFindImage(tl, id) ? _tlLocateImage(tl, id) : null;
    return !!loc && (!_tlLocalSsUnplacedOnly || loc.zone === '__unplaced__');
  };
  const curId = _tlSlideshowIds[_tlSlideshowIdx];
  const before = _tlSlideshowIds.slice(0, _tlSlideshowIdx).filter(alive);
  if (curId && alive(curId)) {
    _tlSlideshowIds = before.concat(curId, _tlSlideshowIds.slice(_tlSlideshowIdx + 1).filter(alive));
    _tlSlideshowIdx = before.length;
    return;
  }
  _tlSlideshowIds = before;
  _tlSlideshowIdx = before.length - 1;
  const next = _tlSlideshowNextId(tl, null);
  if (next) _tlSlideshowShow(tl, next);
  _tlSlideshowIdx = Math.max(0, _tlSlideshowIdx);
}

function _tlRenderSlideshow(tl) {
  _tlSlideshowSync(tl);
  const stage = document.getElementById('tl-slideshow-stage');
  const prevBtn = document.getElementById('tl-slideshow-prev');
  const nextBtn = document.getElementById('tl-slideshow-next');
  if (!stage) return;
  const imgId = _tlSlideshowIds[_tlSlideshowIdx] || null;
  const img = imgId ? tlFindImage(tl, imgId) : null;
  const isText = !!img && (img.type || 'image') === 'text';
  // Élément reconstruit seulement s'il a changé (sinon l'image clignoterait à chaque rendu).
  const shown = stage._tlShown;
  const same = shown && img && shown.id === img.id && shown.src === img.src && shown.type === img.type
    && shown.color === img.color && shown.name === img.name;
  const animDir = _tlSlideshowAnimDir;
  _tlSlideshowAnimDir = 0;
  // L'élément sélectionné quitte l'affichage : sélection retirée (Suppr ne doit jamais supprimer un
  // élément qu'on ne voit plus).
  if (shown && (!img || shown.id !== img.id) && _tlSelectedImgId === shown.id) {
    _tlSelectedImgId = null;
    document.querySelectorAll('.tl-img-card.selected').forEach(c => c.classList.remove('selected'));
  }
  if (!same) {
    // Roulette : l'ancien élément reste le temps de sortir sur le côté (cf _tlSlideshowAnimate).
    stage.querySelectorAll('.tl-slideshow-item--out').forEach(e => e.remove());
    const prevEl = stage.querySelector('.tl-slideshow-item');
    const animate = !!(animDir && prevEl && img && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let prevBox = null;
    if (animate) {
      const sr = stage.getBoundingClientRect();
      // offset* = position sans la transformation en cours (clics rapides : animation pas finie).
      prevBox = { left: sr.left + prevEl.offsetLeft, top: sr.top + prevEl.offsetTop, w: prevEl.offsetWidth, h: prevEl.offsetHeight,
        transform: prevEl.getAnimations().length ? getComputedStyle(prevEl).transform : null,
        opacity: prevEl.getAnimations().length ? getComputedStyle(prevEl).opacity : '1' };
      prevEl.getAnimations().forEach(a => a.cancel());
    }
    stage.innerHTML = '';
    stage._tlShown = img ? { id: img.id, src: img.src, type: img.type, color: img.color, name: img.name } : null;
    if (!img && _tlLocalSsUnplacedOnly) {
      // "Non placés uniquement", plus rien à placer : cadre vide où déposer un élément d'un tier
      // (il repasse en Non placés et s'affiche, cf dragover/drop sur #tl-slideshow-stage).
      const zone = document.createElement('div');
      zone.className = 'tl-slideshow-dropzone';
      zone.textContent = 'Dépose des images ici';
      stage.appendChild(zone);
    } else if (!img) {
      const empty = document.createElement('div');
      empty.className = 'tl-slideshow-empty';
      empty.textContent = 'Aucun élément';
      stage.appendChild(empty);
    } else if (isText) {
      const el = document.createElement('div');
      el.className = 'tl-slideshow-item tl-slideshow-text';
      el.draggable = true; // glissable vers un tier (cf dragstart sur #tl-slideshow-stage)
      el.style.background = img.color || TL_TEXT_CARD_COLOR;
      el.textContent = img.name;
      stage.appendChild(el);
    } else {
      const el = document.createElement('img');
      el.className = 'tl-slideshow-item tl-slideshow-img';
      el.draggable = true; // glissable vers un tier (cf dragstart sur #tl-slideshow-stage)
      el.alt = img.name || '';
      const knownAr = _tlSlideshowArCache.get(img.src);
      if (knownAr) el.style.setProperty('--ar', knownAr);
      el.addEventListener('load', () => {
        if (el.naturalWidth && el.naturalHeight) {
          el.style.setProperty('--ar', el.naturalWidth / el.naturalHeight);
          _tlSlideshowArCache.set(img.src, el.naturalWidth / el.naturalHeight);
          _tlSlideshowFitWidthSoon();
        }
      });
      el.src = img.src;
      stage.appendChild(el);
    }
    if (animate) _tlSlideshowAnimate(stage, prevEl, prevBox, stage.querySelector('.tl-slideshow-item'), animDir);
  }
  _tlSlideshowPreload(tl);
  _tlSlideshowFitWidth(tl);
  const item = stage.querySelector('.tl-slideshow-item:not(.tl-slideshow-item--out)');
  if (item) {
    item.classList.toggle('tl-slideshow-item--highlight', img.id === _tlHighlightedImgId(tl));
    item.classList.toggle('tl-highlight-done', img.id === _tlHighlightedImgId(tl) && _tlHighlightAllPlaced(tl));
    item.classList.toggle('tl-slideshow-item--selected', img.id === _tlSelectedImgId);
  }
  const nameEl = document.getElementById('tl-slideshow-name');
  if (nameEl) nameEl.textContent = img && !isText ? (img.name || '') : '';
  // Pastille à la couleur du tier de l'élément, à gauche du nom (rien si non placé ou sans nom).
  const dotEl = document.getElementById('tl-slideshow-tier-dot');
  if (dotEl) {
    const imgLoc = img ? _tlLocateImage(tl, img.id) : null;
    const imgTier = imgLoc ? tl.tiers.find(t => t.id === imgLoc.zone) : null;
    dotEl.style.background = imgTier ? imgTier.color : '';
    dotEl.classList.toggle('hidden', !imgTier || !nameEl || !nameEl.textContent);
  }
  if (prevBtn) prevBtn.disabled = _tlSlideshowIdx <= 0;
  if (nextBtn) nextBtn.disabled = _tlSlideshowIdx >= _tlSlideshowIds.length - 1 && !_tlSlideshowNextId(tl, imgId, true);
  const loc = img ? _tlLocateImage(tl, img.id) : null;
  _tlRenderSlideshowTierBtns(tl, loc ? loc.zone : null, !!img);
  _tlSlideshowMarkCard(img && loc && loc.zone !== '__unplaced__' ? img.id : null);
}

// Élément affiché déjà placé : cadre jaune sur sa carte dans les tiers (comme la surbrillance du mode
// Comparaison) et, quand l'élément affiché ou son tier change, défilement pour la rendre visible
// (vertical dans le cadre Tiers, horizontal dans le tier en rangée unique). Jamais de défilement à un
// simple re-rendu : le défilement manuel de l'utilisateur est respecté.
function _tlSlideshowMarkCard(imgId) {
  let card = null;
  tlTiersZone.querySelectorAll('.tl-tier-images > .tl-img-card').forEach(c => {
    const on = !!imgId && c.dataset.imgId === imgId;
    c.classList.toggle('tl-compare-highlight', on);
    if (on) card = c;
  });
  const key = card ? imgId + '|' + (card.closest('.tl-tier-images')?.dataset.dropzone || '') : null;
  const scrollToCard = !!card && key !== _tlSlideshowScrolledFor;
  _tlSlideshowScrolledFor = key;
  // Élément qui vient d'arriver dans un tier (cf _tlSlideshowRevealId) : rendu entièrement visible lui
  // aussi, mais priorité au cadre jaune (choix utilisateur) : s'il y en a un, défilement vertical et
  // rangée du cadre jaune lui sont réservés.
  const revealId = _tlSlideshowRevealId;
  _tlSlideshowRevealId = null;
  const revealCard = revealId && revealId !== imgId
    ? tlTiersZone.querySelector(`.tl-tier-images > .tl-img-card[data-img-id="${CSS.escape(revealId)}"]`) : null;
  if (revealCard && !(card && card.parentElement === revealCard.parentElement)) {
    const vertical = !card;
    _tlSlideshowRevealCard(revealCard, vertical);
    // Image pas encore chargée : sa taille peut changer, on recommence au chargement.
    const im = revealCard.querySelector('img');
    if (im && !im.complete) im.addEventListener('load', () => { if (revealCard.isConnected) _tlSlideshowRevealCard(revealCard, vertical); }, { once: true });
  }
  if (scrollToCard) _tlSlideshowRevealCard(card, true);
}

// Défile pour que la carte soit entièrement visible (centrée) : verticalement dans le cadre Tiers
// (si vertical), horizontalement dans la rangée de son tier. Positions absolues (scrollTo), pour
// que deux défilements à la suite ne s'additionnent pas.
function _tlSlideshowRevealCard(card, vertical) {
  const cardRect = card.getBoundingClientRect();
  if (vertical) {
    const zoneRect = tlTiersZone.getBoundingClientRect();
    if (cardRect.top < zoneRect.top || cardRect.bottom > zoneRect.bottom) {
      const delta = (cardRect.top + cardRect.height / 2) - (zoneRect.top + zoneRect.height / 2);
      tlTiersZone.scrollTo({ top: tlTiersZone.scrollTop + delta, behavior: 'smooth' });
    }
  }
  const row = card.closest('.tl-tier-images');
  if (!row || row.scrollWidth <= row.clientWidth) return;
  const rowRect = row.getBoundingClientRect();
  if (cardRect.left < rowRect.left || cardRect.right > rowRect.right) {
    const delta = (cardRect.left + cardRect.width / 2) - (rowRect.left + rowRect.width / 2);
    row.scrollTo({ left: row.scrollLeft + delta, behavior: 'smooth' });
  }
}

// Clic sur un élément d'un tier : l'affiche à droite. Déjà proposé dans la boucle actuelle → on
// remonte jusqu'à lui (comme ←, sans valeur de décision) ; sinon il est affiché juste après
// l'élément actuel (les éléments quittés avec ← restent à suivre avec →).
function _tlSlideshowJumpTo(tl, id) {
  if (!tl || tl.id !== _tlSlideshowTlId) return;
  if (_tlLocalSsUnplacedOnly) return; // "Non placés uniquement" : un élément placé n'est jamais affiché
  const curIdx = _tlSlideshowIdx;
  if (_tlSlideshowIds[curIdx] === id) return;
  const idx = _tlSlideshowSeen.has(id) ? _tlSlideshowIds.lastIndexOf(id) : -1;
  if (idx !== -1) {
    _tlSlideshowIdx = idx;
  } else {
    _tlSlideshowIds.splice(curIdx + 1, 0, id);
    _tlSlideshowIdx = curIdx + 1;
    _tlSlideshowSeen.add(id);
  }
  _tlSlideshowAnimDir = _tlSlideshowIdx < curIdx ? -1 : 1;
  _tlRenderSlideshow(tl);
}

// Boutons d'envoi (cf #tl-slideshow-tier-btns) : un par tier, à sa couleur et à son nom, puis
// "Non placé" (neutre) ; contour blanc sur la zone où se trouve déjà l'élément affiché.
function _tlRenderSlideshowTierBtns(tl, curZone, hasItem) {
  _tlFillTierBtns(document.getElementById('tl-slideshow-tier-btns'), tl, curZone, hasItem);
}
// Construit les boutons d'envoi dans box (diaporama, et zoom d'un élément — cf _tlOpenImgZoom).
// --tl-tb-n = nombre de boutons : trop nombreux, ils rétrécissent au lieu de défiler (cf style.css).
function _tlFillTierBtns(box, tl, curZone, hasItem) {
  if (!box) return;
  box.innerHTML = '';
  box.style.setProperty('--tl-tb-n', tl.tiers.length + 1);
  const add = (zone, label, color) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-slideshow-tier-btn' + (zone === '__unplaced__' ? ' tl-slideshow-tier-btn--unplaced' : '')
      + (zone === curZone ? ' tl-slideshow-tier-btn--current' : '');
    b.dataset.zone = zone;
    if (color) b.style.background = color;
    b.textContent = label;
    b.disabled = !hasItem;
    box.appendChild(b);
  };
  tl.tiers.forEach(t => add(t.id, t.label, t.color));
  // "(m/n)" = même compteur que le cadre Non placés (cf _tlUpdateUnplacedCount).
  const total = tl.unplaced.length + tl.tiers.reduce((sum, t) => sum + t.items.length, 0);
  add('__unplaced__', 'Non placé (' + tl.unplaced.length + '/' + total + ')', null);
}

function _tlSlideshowGo(delta) {
  const tl = tlActiveTierlist();
  if (!tl || tl.id !== _tlSlideshowTlId) return;
  if (delta < 0) {
    if (_tlSlideshowIdx > 0) _tlSlideshowIdx--;
  } else if (_tlSlideshowIdx < _tlSlideshowIds.length - 1) {
    // ← n'est pas une décision : après être revenu en arrière, on retrouve dans l'ordre les éléments
    // quittés avec ← (dès qu'on a décidé pour celui-ci : placé ou passé avec →).
    _tlSlideshowIdx++;
  } else {
    const curId = _tlSlideshowIds[_tlSlideshowIdx] || null;
    const next = _tlSlideshowNextId(tl, curId);
    if (next && next !== curId) _tlSlideshowShow(tl, next);
  }
  _tlSlideshowAnimDir = delta;
  _tlRenderSlideshow(tl);
}

// Passage d'un élément à l'autre en "roulette" : l'ancien tourne et part sur le côté pendant que le
// nouveau arrive de l'autre côté (dir > 0 = suivant : de droite à gauche). L'ancien est posé en
// absolu à sa place exacte, puis retiré à la fin.
const _TL_SLIDESHOW_ANIM_MS = 380;
function _tlSlideshowWheel(x, deg, scale) {
  return 'perspective(2000px) translateX(' + x + '%) rotateY(' + deg + 'deg) scale(' + scale + ')';
}
function _tlSlideshowAnimate(stage, prevEl, prevBox, newEl, dir) {
  const s = dir > 0 ? 1 : -1;
  const opts = { duration: _TL_SLIDESHOW_ANIM_MS, easing: 'cubic-bezier(.22,.61,.36,1)' };
  const rest = _tlSlideshowWheel(0, 0, 1);
  const sr = stage.getBoundingClientRect();
  prevEl.classList.add('tl-slideshow-item--out');
  Object.assign(prevEl.style, {
    position: 'absolute', margin: '0', left: (prevBox.left - sr.left) + 'px', top: (prevBox.top - sr.top) + 'px',
    width: prevBox.w + 'px', height: prevBox.h + 'px',
  });
  stage.appendChild(prevEl);
  const out = prevEl.animate([
    { transform: prevBox.transform && prevBox.transform !== 'none' ? prevBox.transform : rest, opacity: prevBox.opacity },
    { transform: _tlSlideshowWheel(-60 * s, -45 * s, 0.7), opacity: 0 },
  ], { ...opts, fill: 'forwards' });
  out.onfinish = () => prevEl.remove();
  if (newEl) newEl.animate([
    { transform: _tlSlideshowWheel(60 * s, 45 * s, 0.7), opacity: 0 },
    { transform: rest, opacity: 1 },
  ], opts);
}

// Précharge les images voisines (2 précédentes, la suivante et les prochains non placés) pour
// connaître leur format avant d'y arriver.
const _tlSlideshowPreloading = new Set();
function _tlSlideshowPreload(tl) {
  const curId = _tlSlideshowIds[_tlSlideshowIdx] || null;
  const ids = [_tlSlideshowIds[_tlSlideshowIdx - 1], _tlSlideshowIds[_tlSlideshowIdx - 2], _tlSlideshowIds[_tlSlideshowIdx + 1], _tlSlideshowNextId(tl, curId, true)]
    .concat(_tlSlideshowSortedUnplaced(tl).filter(id => id !== curId && !_tlSlideshowSeen.has(id)).slice(0, 3));
  for (const id of ids) {
    const img = id ? tlFindImage(tl, id) : null;
    if (!img || (img.type || 'image') === 'text' || !img.src) continue;
    _tlSlideshowLoadAr(img.src);
  }
}
// Format (largeur/hauteur) d'une image, chargée à part ; un format nouveau peut élargir la partie droite.
function _tlSlideshowLoadAr(src) {
  if (_tlSlideshowArCache.has(src) || _tlSlideshowPreloading.has(src)) return;
  _tlSlideshowPreloading.add(src);
  const p = new Image();
  p.onload = () => {
    _tlSlideshowPreloading.delete(src);
    if (p.naturalWidth && p.naturalHeight) {
      _tlSlideshowArCache.set(src, p.naturalWidth / p.naturalHeight);
      _tlSlideshowFitWidthSoon();
    }
  };
  p.onerror = () => _tlSlideshowPreloading.delete(src);
  p.src = src;
}

// Largeur de la partie droite (boutons + flèches + élément) : FIXE pour toute la liste = zone de
// l'élément à la largeur du format d'image le plus large de la liste (à pleine hauteur), plafonnée à
// 40vw. Les flèches collent donc l'élément (exactement si toutes les images ont le même format), la
// flèche → colle le bord droit, et le cadre Tiers prend tout le reste jusqu'aux boutons. 262px = place
// à côté de l'élément (--tl-ss-side), 50px = place du nom (--tl-ss-nav), cf style.css.
function _tlSlideshowFitWidth(tl) {
  const box = document.getElementById('tl-slideshow');
  const main = box && box.querySelector('.tl-slideshow-main');
  if (!main || !main.clientHeight) return;
  // Formats déjà connus grâce aux cartes affichées (images déjà chargées).
  tlEditorBody.querySelectorAll('.tl-img-card img').forEach(el => {
    if (el.complete && el.naturalWidth && el.naturalHeight && !_tlSlideshowArCache.has(el.getAttribute('src'))) {
      _tlSlideshowArCache.set(el.getAttribute('src'), el.naturalWidth / el.naturalHeight);
    }
  });
  let maxAr = 0;
  for (const img of _tlGetGroupImages(tl)) {
    if (!img || (img.type || 'image') === 'text' || !img.src) continue;
    const ar = _tlSlideshowArCache.get(img.src);
    if (ar) maxAr = Math.max(maxAr, ar);
    else _tlSlideshowLoadAr(img.src);
  }
  const maxW = window.innerWidth * 0.4 - 92;
  const w = maxAr ? Math.max(200, Math.min(maxW, (main.clientHeight - 50) * maxAr)) : maxW;
  box.style.setProperty('--tl-ss-width', Math.round(w + 262) + 'px');
}
let _tlSlideshowFitRaf = 0;
function _tlSlideshowFitWidthSoon() {
  if (_tlSlideshowFitRaf) return;
  _tlSlideshowFitRaf = requestAnimationFrame(() => {
    _tlSlideshowFitRaf = 0;
    const tl = tlActiveTierlist();
    if (tl && tl.id === _tlSlideshowTlId) _tlSlideshowFitWidth(tl);
  });
}
window.addEventListener('resize', () => { if (_tlSlideshowTlId) _tlSlideshowFitWidthSoon(); });

// Bouton d'envoi : place l'élément affiché en fin du tier (ou des Non placés si tierId =
// '__unplaced__'), puis élément suivant. Déjà dans cette zone : rien ne bouge, on passe au suivant.
function _tlSlideshowPlace(tierId) {
  const tl = tlActiveTierlist();
  if (!tl || tl.id !== _tlSlideshowTlId) return;
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  const tier = tierId === '__unplaced__' ? null : tl.tiers.find(t => t.id === tierId);
  if (!imgId || (!tier && tierId !== '__unplaced__')) return;
  const from = _tlLocateImage(tl, imgId);
  if (from && from.zone !== tierId) {
    // Même enregistrement que le glisser-déposer (tlDrop) : annulable, groupe seul, patch des 2 zones.
    _tlPushUndoOp({ tierlistId: tl.id, type: 'moveImage', imgId, fromZone: from.zone, fromIndex: from.index });
    _tlRemoveImageFromAllZones(tl, imgId);
    (tier ? tier.items : tl.unplaced).push(imgId);
    tlTouchFolderChain(_tlEffectiveFolderId(tl));
    tlSaveGroup(_tlGroupRoot(tl).id);
    if (!_tlMoveImageCard(tl, imgId, from.zone, tierId) && !_tlPatchImageMove(tl, from.zone, tierId)) tlRender(true);
    if (tier) _tlSlideshowRevealId = imgId; // rendu entièrement visible (cf _tlSlideshowMarkCard)
  }
  _tlSlideshowGo(1);
}

// ── Bouton Mode (rangée de contrôle, centre) : Classique / Comparaison / Diaporama ──────────────
// Libellé = mode actuel + chevron ; clic = menu sous le bouton, un mode impossible ici y est
// transparent et non cliquable (Diaporama : listes seulement ; Comparaison : au moins 2 listes).
const _TL_MODES = [
  ['classic', 'Classique', 'layout-list'],
  ['compare', 'Comparaison', 'columns-2'],
  ['slideshow', 'Diaporama', 'presentation'],
];
function _tlCurrentMode() {
  if (document.body.classList.contains('compare-tierlist-mode')) return 'compare';
  return _tlSlideshowTlId ? 'slideshow' : 'classic';
}
function _tlModeAvailable(mode, tl) {
  if (!tl || tl.archived) return false;
  if (mode === 'slideshow') return !tl.isTemplate;
  if (mode === 'compare') return _tlGetGroupMembers(tl).filter(m => !m.isTemplate && !m.archived).length >= 2;
  return true;
}
function _tlUpdateModeBtn() {
  const btn = document.getElementById('tl-btn-mode');
  if (!btn) return;
  const tl = tlActiveTierlist();
  btn.classList.toggle('hidden', !tl || !!tl.archived);
  const [mode, label, icon] = _TL_MODES.find(m => m[0] === _tlCurrentMode());
  if (btn.dataset.mode === mode) return;
  btn.dataset.mode = mode;
  btn.innerHTML = `<i data-lucide="${icon}"></i> Mode ${label}<i data-lucide="chevron-down" class="tl-mode-chevron"></i>`;
  if (window.lucide) lucide.createIcons({ root: btn });
}
function _tlSetMode(mode) {
  const cur = _tlCurrentMode();
  if (mode === cur || !_tlModeAvailable(mode, tlActiveTierlist())) return;
  if (cur === 'slideshow') _tlResetSlideshowState();
  if (cur === 'compare') _exitCompareTierlistMode();
  if (mode === 'slideshow') { _tlStartSlideshow(); return; } // fait le rendu
  if (mode === 'compare') _tlStartCompare();
  tlRender();
}
document.getElementById('tl-btn-mode')?.addEventListener('click', e => {
  e.stopPropagation();
  const btn = e.currentTarget;
  // Re-clic sur le bouton, menu ouvert : le fermer.
  if (btn._menu && btn._menu.isConnected) { btn._menu._close(); btn._menu = null; return; }
  const tl = tlActiveTierlist();
  const { menu, close } = _tlMakeCtxMenu(btn, null);
  const cur = _tlCurrentMode();
  _TL_MODES.forEach(([mode, label, icon]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'ctx-menu-item' + (mode === cur ? ' ctx-active' : '') + (_tlModeAvailable(mode, tl) ? '' : ' tl-mode-unavailable');
    item.innerHTML = `<i data-lucide="${icon}"></i>Mode ${label}`;
    item.addEventListener('click', () => { close(); _tlSetMode(mode); });
    menu.appendChild(item);
  });
  _positionMenuBelow(menu, btn);
  btn._menu = menu;
});
document.getElementById('tl-slideshow-prev')?.addEventListener('click', () => _tlSlideshowGo(-1));
document.getElementById('tl-slideshow-next')?.addEventListener('click', () => _tlSlideshowGo(1));
document.getElementById('tl-slideshow-stage')?.addEventListener('dblclick', e => {
  if (!e.target.closest('.tl-slideshow-item')) return;
  const tl = tlActiveTierlist();
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  if (tl && tl.id === _tlSlideshowTlId && imgId) _tlSetImageToPlace(tl, imgId);
});
// Clic gauche sur l'élément affiché = le sélectionner (cadre de sélection, Suppr le supprime), comme
// une carte ; re-clic = désélectionner (cf écouteur 'click' de document pour un clic ailleurs).
document.getElementById('tl-slideshow-stage')?.addEventListener('click', e => {
  const item = e.target.closest('.tl-slideshow-item');
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  if (!item || item.classList.contains('tl-slideshow-item--out') || !imgId) return;
  _tlSelectedImgId = _tlSelectedImgId === imgId ? null : imgId;
  // Sa carte dans les tiers (s'il est placé) suit la même sélection.
  document.querySelectorAll(`.tl-img-card.selected, .tl-tier-images > .tl-img-card[data-img-id="${CSS.escape(imgId)}"]`)
    .forEach(c => c.classList.toggle('selected', c.dataset.imgId === _tlSelectedImgId));
  item.classList.toggle('tl-slideshow-item--selected', _tlSelectedImgId === imgId);
});
// Clic droit sur l'élément affiché = mêmes options qu'une carte (Zoomer, Renommer, Remplacer, Supprimer).
document.getElementById('tl-slideshow-stage')?.addEventListener('contextmenu', e => {
  const item = e.target.closest('.tl-slideshow-item');
  const tl = tlActiveTierlist();
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  const img = tl && tl.id === _tlSlideshowTlId && imgId ? tlFindImage(tl, imgId) : null;
  if (!item || item.classList.contains('tl-slideshow-item--out') || !img) return;
  e.preventDefault();
  e.stopPropagation();
  _tlShowImgCtxMenu(e, tl, img);
});
// Glisser l'élément affiché vers un tier : même mécanique que les cartes (tlDragImgId → tlDrop, qui
// passe ensuite à l'élément suivant, cf _tlSlideshowDragFromStage).
document.getElementById('tl-slideshow-stage')?.addEventListener('dragstart', e => {
  const item = e.target.closest('.tl-slideshow-item');
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  if (!item || item.classList.contains('tl-slideshow-item--out') || !imgId) { e.preventDefault(); return; }
  tlDragImgId = imgId;
  _tlSlideshowDragFromStage = true;
  e.dataTransfer.effectAllowed = 'move';
});
document.getElementById('tl-slideshow-stage')?.addEventListener('dragend', () => {
  tlDragImgId = null;
  _tlSlideshowDragFromStage = false;
  tlClearDropBefore();
  _tlClearDragSourceHidden();
});
// Boutons d'envoi (reconstruits à chaque rendu : délégation sur leur conteneur).
document.getElementById('tl-slideshow-tier-btns')?.addEventListener('click', e => {
  const b = e.target.closest('.tl-slideshow-tier-btn');
  if (b && !b.disabled) _tlSlideshowPlace(b.dataset.zone);
});
// Flèches gauche/droite du clavier = flèches du diaporama.
document.addEventListener('keydown', e => {
  if (!_tlSlideshowTlId || _currentPage !== 'tierlist') return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
  if (document.querySelector('.modal-overlay:not(.hidden)')) return;
  e.preventDefault();
  _tlSlideshowGo(e.key === 'ArrowLeft' ? -1 : 1);
});

// Bouton "Non placés uniquement" (rangée de contrôle, tout à droite, diaporama seulement) : pref perso.
function _tlApplySsUnplacedOnlyBtn() {
  const btn = document.getElementById('tl-ss-unplaced-only-toggle');
  if (!btn) return;
  btn.innerHTML = `<i data-lucide="${_tlLocalSsUnplacedOnly ? 'square-check' : 'square'}"></i> Non placés uniquement`;
  if (window.lucide) lucide.createIcons({ root: btn });
}
document.getElementById('tl-ss-unplaced-only-toggle')?.addEventListener('click', () => {
  _tlLocalSsUnplacedOnly = !_tlLocalSsUnplacedOnly;
  _tlApplySsUnplacedOnlyBtn();
  saveUserPrefs({ tlSlideshowUnplacedOnly: _tlLocalSsUnplacedOnly });
  // Élément placé affiché : remplacé par le prochain non placé (cf _tlSlideshowSync).
  const tl = tlActiveTierlist();
  if (tl && tl.id === _tlSlideshowTlId) _tlRenderSlideshow(tl);
});

// Cadre vide "Dépose des images ici" (Non placés uniquement, plus rien à placer) : un élément d'un
// tier déposé dessus repasse en fin de Non placés et s'affiche aussitôt.
document.getElementById('tl-slideshow-stage')?.addEventListener('dragover', e => {
  const zone = e.target.closest('.tl-slideshow-dropzone');
  if (!zone || !tlDragImgId) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  zone.classList.add('drag-over');
});
document.getElementById('tl-slideshow-stage')?.addEventListener('dragleave', e => {
  const zone = e.target.closest('.tl-slideshow-dropzone');
  if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drag-over');
});
document.getElementById('tl-slideshow-stage')?.addEventListener('drop', e => {
  if (!e.target.closest('.tl-slideshow-dropzone')) return;
  e.preventDefault();
  const imgId = tlDragImgId;
  tlDragImgId = null; // la carte glissée est retirée de son tier : son dragend peut ne pas arriver
  tlClearDropBefore();
  _tlClearDragSourceHidden();
  const tl = tlActiveTierlist();
  if (!imgId || !tl || tl.id !== _tlSlideshowTlId) return;
  const from = _tlLocateImage(tl, imgId);
  if (!from || from.zone === '__unplaced__') return;
  // Même enregistrement que le glisser-déposer (tlDrop) : annulable, groupe seul, patch des 2 zones.
  _tlPushUndoOp({ tierlistId: tl.id, type: 'moveImage', imgId, fromZone: from.zone, fromIndex: from.index });
  _tlRemoveImageFromAllZones(tl, imgId);
  tl.unplaced.push(imgId);
  tlTouchFolderChain(_tlEffectiveFolderId(tl));
  tlSaveGroup(_tlGroupRoot(tl).id);
  if (!_tlMoveImageCard(tl, imgId, from.zone, '__unplaced__') && !_tlPatchImageMove(tl, from.zone, '__unplaced__')) tlRender(true);
  _tlSlideshowShow(tl, imgId);
  _tlRenderSlideshow(tl);
});

// Nom de l'élément affiché : clic = renommer, curseur au caractère cliqué ; double-clic = tout
// sélectionner (comme le nom des éléments placés, cf tlBuildImgCard).
let _tlSsNameClickTimer = null;
document.getElementById('tl-slideshow-name')?.addEventListener('click', e => {
  e.stopPropagation();
  if (_tlSsNameClickTimer) { clearTimeout(_tlSsNameClickTimer); _tlSsNameClickTimer = null; return; }
  const caretOffset = _tlCaretOffsetFromClick(e.currentTarget, e.clientX, e.clientY);
  _tlSsNameClickTimer = setTimeout(() => {
    _tlSsNameClickTimer = null;
    _tlSlideshowRenameName(caretOffset);
  }, 220);
});
document.getElementById('tl-slideshow-name')?.addEventListener('dblclick', e => {
  e.stopPropagation();
  if (_tlSsNameClickTimer) { clearTimeout(_tlSsNameClickTimer); _tlSsNameClickTimer = null; }
  _tlSlideshowRenameName(null);
});
// Le nom (span fixe du diaporama) est masqué le temps de l'édition, un champ prend sa place ; la
// validation refait un tlRender() complet, comme _tlInlineRenameImg.
function _tlSlideshowRenameName(caretOffset) {
  const tl = tlActiveTierlist();
  const imgId = _tlSlideshowIds[_tlSlideshowIdx];
  const img = tl && tl.id === _tlSlideshowTlId && imgId ? tlFindImage(tl, imgId) : null;
  const nameEl = document.getElementById('tl-slideshow-name');
  if (!img || !nameEl || !nameEl.textContent || nameEl.classList.contains('hidden')) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = img.name || '';
  input.className = 'tl-slideshow-name-input';
  nameEl.classList.add('hidden');
  nameEl.after(input);
  input.focus();
  if (caretOffset !== null && caretOffset !== undefined) input.setSelectionRange(caretOffset, caretOffset);
  else input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    const cur = tlFindImage(tl, imgId); // re-résolu par id (cf _tlInlineRenameImg)
    const newName = input.value.trim();
    input.remove();
    nameEl.classList.remove('hidden');
    if (save && cur && newName && newName !== cur.name) {
      _tlPushUndoOp({ tierlistId: tl.id, groupRootId: _tlGroupRoot(tl).id, type: 'renameImage', imgId: cur.id, oldName: cur.name });
      cur.name = newName;
      cur.updatedAt = Date.now();
      tlSave(_tlGroupRoot(tl).id);
    }
    tlRender();
  };
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
}

// Texte "(Template \ Dossier)" à afficher à côté d'une tierlist archivée/supprimée, pour donner
// son contexte d'origine (elle n'apparaît plus dans son emplacement habituel du panneau Dossiers).
// tl peut être un objet vivant de tlState.tierlists OU un objet figé venant de la corbeille (data).
// includeFolder=false quand le dossier est déjà visuellement représenté par l'imbrication de l'affichage.
function _tlContextLabel(tl, includeFolder = true) {
  const parts = [];
  if (tl.templateId) {
    const template = tlState.tierlists.find(t => t.id === tl.templateId && t.isTemplate);
    parts.push(template ? template.name : '(template supprimé)');
  }
  if (includeFolder && _tlEffectiveFolderId(tl)) {
    const folder = (tlState.folders || []).find(f => f.id === _tlEffectiveFolderId(tl));
    parts.push(folder ? folder.name : '(dossier supprimé)');
  }
  return parts.length > 0 ? ' (' + parts.join(' \\ ') + ')' : '';
}

function _tlFolderIsEmpty(folder) {
  const hasSubFolders = (tlState.folders || []).some(f => !f.archived && f.parentId === folder.id);
  const hasContent = tlState.tierlists.some(t => !t.archived && t.folderId === folder.id);
  return !hasSubFolders && !hasContent;
}

function _tlRenderFolderEmptyState(folder) {
  const el = document.getElementById('tl-folder-empty-state');
  if (!el) return;
  el.classList.remove('hidden');
  document.getElementById('tl-folder-empty-btn-folders').onclick = openTlSidebar;
  document.getElementById('tl-folder-empty-btn-folder').onclick = () => tlOpenFolderModal('create', null, '', folder.id);
  document.getElementById('tl-folder-empty-btn-template').onclick = () => tlOpenNewTemplateModal(folder.id);
}

function _tlHideFolderEmptyState() {
  const el = document.getElementById('tl-folder-empty-state');
  if (el) el.classList.add('hidden');
}

// Ouvre (déplie) tous les ancêtres d'un dossier dans le drawer tierlist (sessionStorage tl_folder_open_<id>).
function _tlExpandFolderAncestors(folderId) {
  let current = (tlState.folders || []).find(f => f.id === folderId);
  current = current && current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  while (current) {
    sessionStorage.setItem('tl_folder_open_' + current.id, '1');
    current = current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  }
}

function _tlAncestorIdsOf(folderId) {
  const ids = [];
  let current = (tlState.folders || []).find(f => f.id === folderId);
  current = current && current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  while (current) {
    ids.push(current.id);
    current = current.parentId ? (tlState.folders || []).find(f => f.id === current.parentId) : null;
  }
  return ids;
}

function _tlDepthOf(folderId) {
  return _tlAncestorIdsOf(folderId).length;
}

// Templates à venir (page Dossiers et menu Chemin Tier List) : seuls les templates NON ARCHIVÉS
// (softArchived), dans les dossiers qui en contiennent. Une entrée { f, tpl } par template (chemin
// complet jusqu'au template) : un dossier à plusieurs templates en donne plusieurs, du plus récemment
// créé au plus ancien (ordre inverse de tlState.tierlists, où tlCreate ajoute en fin).
function _tlUpcomingTemplateRows() {
  const isUpcoming = t => t.isTemplate && !t.archived && !t.softArchived;
  const hasTemplate = f => tlState.tierlists.some(t => isUpcoming(t) && t.folderId === f.id);
  const sorted = (tlState.folders || [])
    .filter(f => !f.archived && f.updatedAt && hasTemplate(f))
    // À updatedAt égal (même événement, propagé par tlTouchFolderChain à toute la chaîne), le dossier
    // le plus profond doit être considéré en premier pour que la déduplication le retienne, lui.
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0) || _tlDepthOf(b.id) - _tlDepthOf(a.id));
  const rows = [];
  _dedupeAncestorFolders(sorted, _tlAncestorIdsOf).forEach(f => {
    tlState.tierlists.filter(t => isUpcoming(t) && t.folderId === f.id).reverse()
      .forEach(tpl => rows.push({ f, tpl }));
  });
  return rows;
}

// Cadre "Templates à venir" de la page Dossiers ; clic = menu de choix (template, une de ses listes,
// nouvelle liste). Toujours affiché, à hauteur fixe de 3 lignes même s'il y en a moins (CSS .fp-recent-list).
function _tlRenderRecentFolderPaths() {
  const container = document.getElementById('tl-folders-panel-recent');
  if (!container) return;
  container.innerHTML = '';
  const rows = _tlUpcomingTemplateRows();

  const title = document.createElement('div');
  title.className = 'fp-recent-title';
  title.textContent = 'Templates à venir';
  container.appendChild(title);

  const list = document.createElement('div');
  list.className = 'fp-recent-list';
  rows.forEach(({ f, tpl }) => {
    const row = document.createElement('div');
    row.className = 'fp-recent-row';
    const icon = document.createElement('span');
    icon.className = 'fp-recent-icon';
    icon.innerHTML = '<i data-lucide="scroll"></i>';
    const path = document.createElement('span');
    path.className = 'fp-recent-path';
    path.textContent = _tlFolderPath(f.id) + ' \\ ' + tpl.name;
    const ctxBtn = document.createElement('button');
    ctxBtn.className = 'fp-folder-ctx-btn';
    ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
    ctxBtn.title = 'Options';
    row.appendChild(icon);
    row.appendChild(path);
    row.appendChild(ctxBtn);
    // Clic : demander où aller (template, une de ses listes, nouvelle liste), comme la soirée en cours.
    row.addEventListener('click', e => {
      if (e.target === ctxBtn || ctxBtn.contains(e.target)) return;
      e.stopPropagation();
      _tlOpenCeChoiceMenu(row, tpl);
    });
    // Même menu d'options que les lignes template de la liste Dossiers.
    const openMenu = e => { e.stopPropagation(); tlOpenManageModal(tpl.id, row, 'folders'); };
    ctxBtn.addEventListener('click', openMenu);
    row.addEventListener('contextmenu', e => { e.preventDefault(); openMenu(e); });
    list.appendChild(row);
  });
  container.appendChild(list);
  if (window.lucide) lucide.createIcons({ root: container });
}

// Fil d'Ariane du panneau Dossiers Tier List — navigue via _tlFoldersNavFolderId (niveau courant).
function _tlRenderFoldersBreadcrumb(onNavigate) {
  const crumbContainer = document.getElementById('tl-icons-breadcrumb');
  if (!crumbContainer) return { currentFolder: null, path: [] };

  const currentFolder = _tlFoldersNavFolderId ? (tlState.folders || []).find(f => f.id === _tlFoldersNavFolderId) : null;
  if (_tlFoldersNavFolderId && !currentFolder) _tlFoldersNavFolderId = null;

  const path = [];
  let anc = currentFolder;
  while (anc) { path.unshift(anc); anc = anc.parentId ? (tlState.folders || []).find(f => f.id === anc.parentId) : null; }

  crumbContainer.innerHTML = '';
  const rootCrumb = document.createElement('span');
  rootCrumb.className = 'fp-icons-crumb' + (path.length === 0 ? ' current' : '');
  rootCrumb.textContent = 'Racine';
  rootCrumb.addEventListener('click', () => { if (path.length) { _tlFoldersNavFolderId = null; onNavigate(); } });
  crumbContainer.appendChild(rootCrumb);
  path.forEach((f, i) => {
    const sep = document.createElement('span');
    sep.className = 'fp-icons-crumb-sep';
    sep.textContent = '\\';
    crumbContainer.appendChild(sep);
    const crumb = document.createElement('span');
    const isLast = i === path.length - 1;
    crumb.className = 'fp-icons-crumb' + (isLast ? ' current' : '');
    crumb.textContent = f.name;
    if (!isLast) crumb.addEventListener('click', () => { _tlFoldersNavFolderId = f.id; onNavigate(); });
    crumbContainer.appendChild(crumb);
  });

  return { currentFolder, path };
}

// Ligne d'un sous-dossier en vue liste Tier List — même structure/classes que .fp-folder-row côté
// Bingo, mais un dossier Tier List est toujours un pur conteneur (jamais de "contenu direct" à
// ouvrir comme un dossier-bingo) : double-clic descend systématiquement dedans.
function _tlBuildFolderListRow(f, container, rerender) {
  const isActive = f.id === _tlLocalActiveFolderId;
  const row = document.createElement('div');
  row.className = 'fp-folder-row' + (isActive ? ' active' : '') + (f.softArchived ? ' is-archived' : '');
  row.dataset.folderId = f.id;

  const icon = document.createElement('span');
  icon.className = 'fp-folder-icon';
  icon.innerHTML = '<i data-lucide="folder"></i>';

  const name = document.createElement('span');
  name.className = 'fp-folder-name';
  name.textContent = f.name;

  const ctxBtn = document.createElement('button');
  ctxBtn.className = 'fp-folder-ctx-btn';
  ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
  ctxBtn.title = 'Options';

  row.appendChild(icon);
  row.appendChild(name);
  row.appendChild(ctxBtn);

  row.addEventListener('click', e => {
    if (e.target === ctxBtn || ctxBtn.contains(e.target)) return;
    container.querySelectorAll('.fp-folder-row.selected, .fp-list-item.selected').forEach(r => r.classList.remove('selected'));
    row.classList.add('selected');
    _tlFoldersNavFolderId = f.id; rerender();
  });

  const openMenu = e => { e.stopPropagation(); tlOpenFolderManageModal(f.id, row); };
  ctxBtn.addEventListener('click', openMenu);
  row.addEventListener('contextmenu', e => { e.preventDefault(); openMenu(e); });

  return row;
}

// Ligne d'une tierlist/template en vue liste Tier List — même comportement clic/double-clic que
// la tuile équivalente en vue icônes (simple clic = sélection visuelle, double-clic = ouvrir).
function _tlBuildTierlistListRow(tl, container) {
  const isActive = tl.id === _tlLocalActiveTierlistId;
  const row = document.createElement('div');
  row.className = 'fp-folder-row fp-list-item' + (tl.isTemplate ? ' fp-tpl-row' : '') + (isActive ? ' active' : '') + (tl.softArchived ? ' is-archived' : '');
  row.dataset.tierlistId = tl.id;

  const icon = document.createElement('span');
  icon.className = 'fp-folder-icon';
  icon.innerHTML = tl.isTemplate ? '<i data-lucide="scroll"></i>' : '<i data-lucide="scroll-text"></i>';

  const name = document.createElement('span');
  name.className = 'fp-folder-name';
  name.textContent = tl.name;

  const ctxBtn = document.createElement('button');
  ctxBtn.className = 'fp-folder-ctx-btn';
  ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
  ctxBtn.title = 'Options';

  row.appendChild(icon);
  row.appendChild(name);
  // Template : un bouton par liste (ouvre directement cette liste) + petit "+ Tier list" vert, à droite du nom.
  if (tl.isTemplate) row.appendChild(_tlBuildTemplateListsBar(tl));
  row.appendChild(ctxBtn);

  const openThisTierlist = async () => { await tlSwitch(tl.id, false); _switchPage('tierlist'); };
  row.addEventListener('click', e => {
    if (e.target === ctxBtn || ctxBtn.contains(e.target)) return;
    container.querySelectorAll('.fp-folder-row.selected, .fp-list-item.selected').forEach(r => r.classList.remove('selected'));
    row.classList.add('selected');
    // Template : demander où aller (template, une de ses listes, nouvelle liste), comme la soirée en cours.
    if (tl.isTemplate) { e.stopPropagation(); _tlOpenCeChoiceMenu(row, tl); }
    else openThisTierlist();
  });

  const openMenu = e => { e.stopPropagation(); tlOpenManageModal(tl.id, row, 'folders'); };
  ctxBtn.addEventListener('click', openMenu);
  row.addEventListener('contextmenu', e => { e.preventDefault(); openMenu(e); });

  return row;
}

// Boutons d'une ligne template du cadre Dossiers : un par liste du template (clic = ouvrir cette liste),
// puis "+ Tier list" (même fenêtre que "+ Tier list" du menu Liste). Clics arrêtés : la ligne ouvrirait
// sinon le menu de choix du template.
function _tlBuildTemplateListsBar(tpl) {
  const bar = document.createElement('div');
  bar.className = 'fp-tpl-lists';
  tlState.tierlists.filter(t => !t.archived && t.templateId === tpl.id).forEach(m => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fp-tpl-list-btn' + (m.id === _tlLocalActiveTierlistId ? ' active' : '');
    btn.textContent = m.name;
    btn.addEventListener('click', e => { e.stopPropagation(); _tlGoToTierlistFromAnyPage(m.id); });
    bar.appendChild(btn);
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'fp-tpl-list-btn fp-tpl-list-add';
  add.textContent = '+ Tier list';
  // Le template doit être chargé en entier (tiers, non placés) avant d'en générer une liste, sinon la
  // liste naîtrait sans ses tiers et la sauvegarde du groupe écraserait son contenu.
  add.addEventListener('click', async e => {
    e.stopPropagation();
    await _tlEnsureGroupLoaded(tpl.id);
    tlOpenGenerateFromTemplateModal(tpl.id);
  });
  bar.appendChild(add);
  return bar;
}

function tlRenderList() {
  // Colonne Tier List de la page Dossiers : inutile de la reconstruire cachée (ex. à chaque tlRender()
  // sur la page Tier List) — _switchPage('folders') la redessine en y arrivant (_renderFoldersPage).
  if (_currentPage !== 'folders') return;
  if (!tlState.folders) tlState.folders = [];

  _tlRenderRecentFolderPaths();

  tlList.innerHTML = '';
  const tlSortMode = _folderSortMode('tlFoldersSortMode');
  _setSortBtn(document.getElementById('tl-folders-sort-btn'), tlSortMode);

  const { currentFolder } = _tlRenderFoldersBreadcrumb(tlRenderList);
  const parentId = currentFolder ? currentFolder.id : null;

  const subFolders = _sortFoldersList((tlState.folders || []).filter(f => !f.archived && (f.parentId || null) === parentId), tlSortMode);
  // Tierlists/templates de ce niveau — les tierlists rattachées à un template vivant n'apparaissent
  // jamais à plat, seulement via leur template (même filtrage que la vue icônes).
  const levelTierlists = tlState.tierlists.filter(tl => !tl.archived && (tl.folderId || null) === parentId && !_tlHasLiveTemplate(tl));
  const hasContent = subFolders.length > 0 || levelTierlists.length > 0;

  if (!hasContent) {
    const msg = document.createElement('div');
    msg.className = 'tl-list-empty';
    msg.style.cssText = 'color:var(--text-faint);font-style:italic;font-size:0.82rem;padding:8px 4px;';
    msg.textContent = 'Vide.';
    tlList.appendChild(msg);
    return;
  }

  subFolders.forEach(f => tlList.appendChild(_tlBuildFolderListRow(f, tlList, tlRenderList)));
  levelTierlists.forEach(tl => tlList.appendChild(_tlBuildTierlistListRow(tl, tlList)));
  if (window.lucide) lucide.createIcons({ root: tlList });
}

// Peuple la zone images d'UN tier (vide-la d'abord). Factorisé hors de tlRenderTiers pour être
// réutilisé par le patch ciblé de tlDrop (_tlPatchImageMove), qui ne doit reconstruire QUE les
// deux zones (source/destination) concernées par un déplacement d'image plutôt que tous les tiers.
function _tlFillTierImagesDiv(tl, tier, imgsDiv, imgSize) {
  const left = imgsDiv.scrollLeft; // défilement horizontal gardé (rangée unique)
  imgsDiv.innerHTML = '';
  if (tier.items.length === 0) {
    if (!tl.isTemplate) {
      const hint = document.createElement('span');
      hint.className = 'tl-tier-images-empty';
      hint.textContent = 'Dépose des images ici';
      imgsDiv.appendChild(hint);
    }
  } else {
    tier.items.forEach(itemId => {
      const img = tlFindImage(tl, itemId);
      if (img) imgsDiv.appendChild(tlBuildImgCard(tl, img, imgSize));
    });
  }
  if (left) imgsDiv.scrollLeft = left;
}

// Patch ciblé : met à jour uniquement la taille (largeur/hauteur inline) des cartes-images déjà
// dans le DOM d'une zone, sans reconstruire aucun élément ni ré-attacher aucun listener. Utilisé
// pendant le glissement du slider "Taille" (jusqu'à 60x/seconde) à la place d'un tlRender() complet
// — seuls width/height (image ou carte texte) et la largeur du label dépendent de `size`, rien
// d'autre ne change structurellement pour un simple changement de taille.
function _tlPatchImgSizes(zoneEl, size) {
  if (!zoneEl) return;
  zoneEl.querySelectorAll(':scope > .tl-img-card').forEach(card => {
    const media = card.querySelector(':scope > img, :scope > .tl-text-card-content');
    if (media) {
      media.style.width = size + 'px';
      if (media.tagName === 'IMG') media.style.height = size + 'px'; // carte texte : hauteur = son texte
    }
    const label = card.querySelector(':scope > .tl-img-label');
    if (label) label.style.width = size + 'px';
  });
}

// Aperçu local du slider "Taille" (tiers) : patch ciblé au lieu d'un tlRender() complet.
function _tlPreviewImgSize(v) {
  _tlLocalImgSize = v;
  tlTiersZone.querySelectorAll('.tl-tier-images').forEach(imgsDiv => {
    _tlPatchImgSizes(imgsDiv, v);
  });
}

// Aperçu local du slider "Taille" (non placées) : idem pour la zone "à placer".
function _tlPreviewUnplacedImgSize(v) {
  _tlLocalUnplacedImgSize = v;
  _tlPatchImgSizes(tlUnplacedZone, v);
}

function tlRenderTiers(tl) {
  // Même liste qu'au rendu précédent : défilements gardés (cadre Tiers + chaque tier en rangée unique),
  // un rendu (élément ajouté, modif d'un autre utilisateur…) ne doit jamais ramener au début.
  const keepScroll = tlTiersZone._tlRenderedTlId === tl.id;
  const prevTop = tlTiersZone.scrollTop;
  const prevRowLeft = new Map();
  if (keepScroll) tlTiersZone.querySelectorAll('.tl-tier-images[data-dropzone]').forEach(d => { if (d.scrollLeft) prevRowLeft.set(d.dataset.dropzone, d.scrollLeft); });
  tlTiersZone.innerHTML = '';
  const imgSize = _tlLocalImgSize !== null ? _tlLocalImgSize : _tlClampImgSize(tl.imgSize);

  tl.tiers.forEach((tier, tierIdx) => {
    const wrap = document.createElement('div');
    wrap.className = 'tl-tier-wrap';
    wrap.dataset.tierId = tier.id;

    // Colonne settings — en dehors du carré coloré du tier
    const controls = document.createElement('div');
    controls.className = 'tl-tier-controls';

    const settingsBtn = document.createElement('button');
    settingsBtn.className = 'tl-tier-settings-btn';
    settingsBtn.innerHTML = '<i data-lucide="settings"></i>';
    settingsBtn.title = 'Options du tier';
    settingsBtn.addEventListener('click', e => {
      e.stopPropagation();
      _tlShowTierCtxMenu(e, tl, tier, tierIdx, labelText);
    });
    controls.appendChild(settingsBtn);

    wrap.appendChild(controls);

    const row = document.createElement('div');
    row.className = 'tl-tier-row';

    // Cellule label
    const labelCell = document.createElement('div');
    labelCell.className = 'tl-tier-label-cell';
    labelCell.style.background = tier.color;
    labelCell.title = 'Clic droit pour les options';

    const labelText = document.createElement('span');
    labelText.className = 'tl-tier-label-text';
    labelText.textContent = tier.label;
    labelText.title = 'Clic pour renommer (double-clic : tout sélectionner) · Clic droit pour les options';
    let _tierRenameClickTimer = null;
    labelText.addEventListener('click', e => {
      e.stopPropagation();
      if (_tierRenameClickTimer) { clearTimeout(_tierRenameClickTimer); _tierRenameClickTimer = null; return; }
      const caretOffset = _tlCaretOffsetFromClick(labelText, e.clientX, e.clientY);
      _tierRenameClickTimer = setTimeout(() => {
        _tierRenameClickTimer = null;
        _tlInlineRenameTier(labelText, tl, tier, caretOffset);
      }, 220);
    });
    labelText.addEventListener('dblclick', e => {
      e.stopPropagation();
      if (_tierRenameClickTimer) { clearTimeout(_tierRenameClickTimer); _tierRenameClickTimer = null; }
      _tlInlineRenameTier(labelText, tl, tier, null);
    });
    labelCell.appendChild(labelText);

    // Clic droit → menu contextuel tier
    labelCell.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      _tlShowTierCtxMenu(e, tl, tier, tierIdx, labelText);
    });

    row.appendChild(labelCell);

    // Zone images
    const imgsDiv = document.createElement('div');
    imgsDiv.className = 'tl-tier-images';
    imgsDiv.dataset.dropzone = tier.id;
    imgsDiv.addEventListener('dragover', tlDragOver);
    imgsDiv.addEventListener('drop', e => tlDrop(e, tier.id));
    imgsDiv.addEventListener('dragleave', tlDragLeave);

    _tlFillTierImagesDiv(tl, tier, imgsDiv, imgSize);

    row.appendChild(imgsDiv);
    wrap.appendChild(row);
    tlTiersZone.appendChild(wrap);
  });
  tlTiersZone._tlRenderedTlId = tl.id;
  if (keepScroll) {
    tlTiersZone.scrollTop = prevTop;
    tlTiersZone.querySelectorAll('.tl-tier-images[data-dropzone]').forEach(d => {
      const left = prevRowLeft.get(d.dataset.dropzone);
      if (left) d.scrollLeft = left;
    });
  }
  if (window.lucide) lucide.createIcons({ root: tlTiersZone });
}

// ── Renommage inline tier ─────────────────────────────────────────────────────
// Place le curseur dans `input` au caractère le plus proche du point (clientX, clientY) où l'utilisateur
// a cliqué sur `spanEl` (mesuré avant son remplacement) — sinon le clic qui déclenche le renommage
// sélectionnerait tout le texte au lieu de placer le curseur comme un clic normal dans un champ.
function _tlCaretOffsetFromClick(spanEl, clientX, clientY) {
  if (document.caretRangeFromPoint) {
    const range = document.caretRangeFromPoint(clientX, clientY);
    if (range && spanEl.contains(range.startContainer)) return range.startOffset;
  } else if (document.caretPositionFromPoint) {
    const pos = document.caretPositionFromPoint(clientX, clientY);
    if (pos && spanEl.contains(pos.offsetNode)) return pos.offset;
  }
  return null;
}

function _tlInlineRenameTier(spanEl, tl, tier, caretOffset) {
  // textarea plutôt qu'input : un label de tier peut passer sur plusieurs lignes (word-break selon la
  // largeur de la colonne) — un input single-line ne wrap pas et tronque visuellement le texte affiché.
  const input = document.createElement('textarea');
  input.value = tier.label;
  input.rows = 1;
  input.className = 'tl-tier-label-input';
  spanEl.replaceWith(input);
  const autoGrow = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; };
  autoGrow();
  input.addEventListener('input', autoGrow);
  input.focus();
  if (caretOffset !== null) input.setSelectionRange(caretOffset, caretOffset);
  else input.select();

  const commit = () => {
    // Objet tier re-résolu par id : une mise à jour distante reçue pendant la saisie (rendu suspendu,
    // cf _tlEditingInline) a pu remplacer les objets tiers — écrire sur l'ancien perdrait le nom.
    tier = tl.tiers.find(t => t.id === tier.id) || tier;
    const newLabel = input.value.trim();
    if (newLabel && newLabel !== tier.label) {
      _tlPushUndoOp({ tierlistId: tl.id, type: 'editTier', tierId: tier.id, oldLabel: tier.label, oldColor: tier.color });
      tier.label = newLabel;
      tlSave(_tlGroupRoot(tl).id);
    }
    tlRender();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { input.removeEventListener('blur', commit); tlRender(); }
  });
}

// ── Helper : fabrique un ctx-menu TL (même style que Bingo) ──────────────────
// Retourne { menu, addItem, addSep, close }
// close() supprime le menu + retire les listeners document
let _tlActiveCtxMenu = null; // un seul menu TL ouvert à la fois

function _tlMakeCtxMenu(anchorEl, e) {
  // Capturer la position de l'ancre AVANT de fermer un menu TL déjà ouvert : si anchorEl est
  // lui-même un élément de ce menu (ex. bouton ⋮ d'un dropdown), le retirer du DOM d'abord
  // ferait perdre son rect (tout à 0,0) et positionnerait le nouveau menu en haut à gauche.
  let frozenRect = null;
  if (anchorEl) {
    const r = anchorEl.getBoundingClientRect();
    frozenRect = { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  // Sous-menu d'un menu Chemin (clic droit sur une de ses lignes, Bingo ou Tier List) : le menu Chemin
  // reste ouvert derrière. Ses clics ne remontent pas au document (sinon le menu Chemin se fermerait) ;
  // un clic dans le menu Chemin ferme seulement le sous-menu.
  const _src = anchorEl || (e && e.target);
  const parentMenu = (_src && _src.closest) ? _src.closest('.path-menu') : null;
  // Fermer tout menu TL déjà ouvert (sauf le menu Chemin parent)
  if (_tlActiveCtxMenu && _tlActiveCtxMenu !== parentMenu) { _tlActiveCtxMenu.remove(); _tlActiveCtxMenu = null; }

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';

  // Tous les appelants ajoutent leurs items via addItem()/addSep() de façon synchrone juste après
  // l'appel à _tlMakeCtxMenu() (jamais après un await), donc un seul scan Lucide scopé au menu,
  // différé en microtâche (avant le prochain paint, donc sans flash d'icônes manquantes), remplace
  // les scans individuels par item — un menu de 10 items faisait 11 scans de tout `document`.
  queueMicrotask(() => { if (window.lucide) lucide.createIcons({ root: menu }); });

  const close = () => {
    menu.remove();
    // Le menu Chemin Tier List parent redevient le menu actif (Échap le fermera). Jamais celui du
    // Bingo (#path-dropdown-menu, permanent dans la page) : Échap le retirerait du DOM.
    if (_tlActiveCtxMenu === menu) _tlActiveCtxMenu = (parentMenu && parentMenu.isConnected && parentMenu.id !== 'path-dropdown-menu') ? parentMenu : null;
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('contextmenu', onDocCtx);
    if (parentMenu) parentMenu.removeEventListener('click', onParentClick, true);
  };
  menu._close = close;
  const onParentClick = () => close();
  if (parentMenu) {
    parentMenu.addEventListener('click', onParentClick, true);
    menu.addEventListener('click', ev => ev.stopPropagation());
  }
  // Après une action du sous-menu : si elle a ouvert une fenêtre (Renommer, Déplacer, confirmation…),
  // le menu Chemin se ferme (il passerait par-dessus) ; sinon il est redessiné (ex. Archiver).
  const afterSubAction = () => {
    if (!parentMenu || !parentMenu.isConnected || parentMenu.classList.contains('hidden')) return;
    if (document.querySelector('.modal-overlay:not(.hidden)')) {
      if (parentMenu._close) parentMenu._close(); else parentMenu.classList.add('hidden');
    } else if (parentMenu._rerender) parentMenu._rerender();
  };

  // iconName: nom d'icône Lucide (ou '' pour aucune icône), text: libellé affiché
  const addItem = (iconName, text, danger, fn) => {
    const btn = document.createElement('button');
    btn.className = 'ctx-menu-item' + (danger === 'green' ? ' ctx-green' : danger ? ' ctx-danger' : '');
    if (iconName) {
      const i = document.createElement('i');
      i.setAttribute('data-lucide', iconName);
      btn.appendChild(i);
    }
    btn.appendChild(document.createTextNode(text));
    btn.addEventListener('click', () => {
      close();
      const r = fn();
      if (!parentMenu) return;
      afterSubAction();
      if (r && typeof r.then === 'function') r.then(afterSubAction, afterSubAction);
    });
    menu.appendChild(btn);
    return btn;
  };

  const addSep = () => {
    const d = document.createElement('div');
    d.style.cssText = 'height:1px;background:var(--border);margin:4px 0;';
    menu.appendChild(d);
  };

  document.body.appendChild(menu);
  _tlActiveCtxMenu = menu;

  if (parentMenu) {
    // Sous-menu d'un menu Chemin : à côté de lui (à droite, sinon à gauche), jamais par-dessus,
    // aligné sur le haut de la ligne cliquée.
    const pRect = parentMenu.getBoundingClientRect();
    const rowEl = _src.closest('.tl-path-menu-row');
    const top = rowEl ? rowEl.getBoundingClientRect().top : (frozenRect ? frozenRect.top : e.clientY);
    menu.style.left = (pRect.right + 4) + 'px';
    menu.style.top = top + 'px';
    requestAnimationFrame(() => {
      const rect = menu.getBoundingClientRect();
      if (rect.right > window.innerWidth - 8) menu.style.left = Math.max(8, pRect.left - rect.width - 4) + 'px';
      if (rect.bottom > window.innerHeight - 8) menu.style.top = Math.max(8, window.innerHeight - 8 - rect.height) + 'px';
    });
  } else if (frozenRect) positionCtxMenu(menu, null, { getBoundingClientRect: () => frozenRect });
  else positionCtxMenu(menu, e, null);

  const onDocClick = () => close();
  const onDocCtx   = () => close();
  setTimeout(() => {
    document.addEventListener('click', onDocClick, { once: true });
    document.addEventListener('contextmenu', onDocCtx, { once: true });
  }, 0);

  return { menu, addItem, addSep, close };
}

// ── Menu contextuel tier ──────────────────────────────────────────────────────
function _tlShowTierCtxMenu(e, tl, tier, tierIdx, labelSpan) {
  const { addItem, addSep } = _tlMakeCtxMenu(null, e);

  addItem('pencil', 'Renommer', false, () => {
    if (labelSpan && document.body.contains(labelSpan)) _tlInlineRenameTier(labelSpan, tl, tier);
    else tlOpenTierModal({ mode: 'edit', tl, tier });
  });
  addItem('palette', 'Modifier la couleur', false, () => tlOpenTierModal({ mode: 'color', tl, tier }));
  addSep();
  if (tierIdx > 0) {
    addItem('arrow-up', 'Déplacer vers le haut', false, () => {
      _tlPushUndoOp({ tierlistId: tl.id, type: 'reorderTier', tierId: tier.id, fromIndex: tierIdx });
      const [moved] = tl.tiers.splice(tierIdx, 1);
      tl.tiers.splice(tierIdx - 1, 0, moved);
      tlSave(_tlGroupRoot(tl).id); tlRender();
    });
  }
  if (tierIdx < tl.tiers.length - 1) {
    addItem('arrow-down', 'Déplacer vers le bas', false, () => {
      _tlPushUndoOp({ tierlistId: tl.id, type: 'reorderTier', tierId: tier.id, fromIndex: tierIdx });
      const [moved] = tl.tiers.splice(tierIdx, 1);
      tl.tiers.splice(tierIdx + 1, 0, moved);
      tlSave(_tlGroupRoot(tl).id); tlRender();
    });
  }
  addSep();
  addItem('chevron-up', 'Ajouter un tier au-dessus', false, () => {
    const newTier = { id: uid(), label: '?', color: '#888888', items: [] };
    _tlPushUndoOp({ tierlistId: tl.id, type: 'addTier', tierId: newTier.id });
    tl.tiers.splice(tierIdx, 0, newTier);
    tlSave(_tlGroupRoot(tl).id); tlRender();
    tlEditTier(tlActiveTierlist(), tlActiveTierlist().tiers[tierIdx]);
  });
  addItem('chevron-down', 'Ajouter un tier en-dessous', false, () => {
    const newTier = { id: uid(), label: '?', color: '#888888', items: [] };
    _tlPushUndoOp({ tierlistId: tl.id, type: 'addTier', tierId: newTier.id });
    tl.tiers.splice(tierIdx + 1, 0, newTier);
    tlSave(_tlGroupRoot(tl).id); tlRender();
    tlEditTier(tlActiveTierlist(), tlActiveTierlist().tiers[tierIdx + 1]);
  });
  addSep();
  addItem('x', 'Supprimer ce tier', true, () => tlDeleteTier(tl, tier.id));
}

// ── Zoom image (overlay plein écran, lecture seule) ──────────────────────────
// Boîte à taille fixe (largeur = hauteur en vw/vh) impossible à faire suivre le ratio réel de
// l'image via CSS seul puisqu'on utilise background-image (pas <img>, pour échapper au scan
// d'extensions type Fatkun) — donc on mesure l'image en mémoire (jamais insérée dans le DOM) et on
// dimensionne le conteneur nous-mêmes, plafonné à 90vh de haut et 90vw de large.
function _tlOpenImgZoom(img, tl) {
  const modal = document.getElementById('tl-modal-img-zoom');
  const pic = document.getElementById('tl-img-zoom-picture');
  const label = document.getElementById('tl-img-zoom-label');
  if (!modal || !pic) return;
  pic.style.backgroundImage = `url("${img.src}")`;
  modal.classList.remove('hidden');
  const showLabels = _tlLocalShowLabels !== null ? _tlLocalShowLabels : !!(tl && tl.showLabels);
  if (label) {
    label.classList.toggle('hidden', !showLabels);
    label.textContent = img.name || '';
  }
  // Zoomer = sélectionner l'élément (cadre jaune) : en Comparaison, surbrillance dans toutes les
  // listes (comme un clic sur la carte) ; sinon sélection de la carte (Suppr), diaporama compris.
  // Reste sélectionné après la fermeture du zoom (cf _tlZoomCloseGuard).
  if (_tlCurrentMode() === 'compare') {
    _tlCompareHighlightImgId = img.id;
    _tlApplyCompareHighlight();
    _tlCompareScrollToImg(img.id); // visible dans toutes les listes (derrière le zoom, prêt à sa fermeture)
  } else if (tl && tl === tlActiveTierlist()) {
    _tlSelectedImgId = img.id;
    document.querySelectorAll(`.tl-img-card.selected, .tl-img-card[data-img-id="${CSS.escape(img.id)}"]`)
      .forEach(c => c.classList.toggle('selected', c.dataset.imgId === img.id));
    document.querySelectorAll('#tl-slideshow-stage .tl-slideshow-item:not(.tl-slideshow-item--out)').forEach(el =>
      el.classList.toggle('tl-slideshow-item--selected', _tlSlideshowIds[_tlSlideshowIdx] === img.id));
  }
  // Boutons d'envoi à gauche (comme le diaporama), tous les modes, liste seulement (jamais un
  // template) : clic = élément envoyé en fin de cette zone, puis le zoom se ferme (cf _tlZoomPlace).
  const btns = document.getElementById('tl-img-zoom-tier-btns');
  const loc = tl && !tl.isTemplate && !tl.archived ? _tlLocateImage(tl, img.id) : null;
  if (btns) {
    btns.classList.toggle('hidden', !loc);
    btns._tlZoom = loc ? { tlId: tl.id, imgId: img.id } : null;
    if (loc) _tlFillTierBtns(btns, tl, loc.zone, true);
  }
  const probe = new Image();
  probe.onload = () => {
    const maxW = window.innerWidth * 0.9 - (loc ? 166 : 0); // place des boutons (150 + écart 16)
    const maxH = window.innerHeight * 0.9;
    // Toutes les images sont compressées à l'import (~400px de long côté, cf. _tlCompressToBase64),
    // donc leur taille native est toujours petite face à 90vw/90vh — sans cette normalisation le
    // zoom paraît minuscule et incohérent d'une image à l'autre selon leur ratio d'origine. On
    // remonte donc systématiquement à ~70% de l'espace disponible (quitte à légèrement flouter),
    // sauf si l'image est déjà plus grande que ça nativement.
    const targetW = maxW * 0.7;
    const targetH = maxH * 0.7;
    const upscaleRatio = Math.min(targetW / probe.naturalWidth, targetH / probe.naturalHeight);
    const ratio = Math.min(Math.max(upscaleRatio, 1), maxW / probe.naturalWidth, maxH / probe.naturalHeight);
    pic.style.width = Math.round(probe.naturalWidth * ratio) + 'px';
    pic.style.height = Math.round(probe.naturalHeight * ratio) + 'px';
  };
  probe.src = img.src;
}
function _tlCloseImgZoom() {
  const modal = document.getElementById('tl-modal-img-zoom');
  if (modal) modal.classList.add('hidden');
}
document.getElementById('tl-modal-img-zoom')?.addEventListener('click', e => {
  if (e.target.id === 'tl-modal-img-zoom') _tlCloseImgZoom();
});
document.getElementById('tl-img-zoom-tier-btns')?.addEventListener('click', e => {
  const b = e.target.closest('.tl-slideshow-tier-btn');
  const ctx = e.currentTarget._tlZoom;
  if (!b || b.disabled || !ctx) return;
  _tlCloseImgZoom();
  _tlZoomPlace(ctx.tlId, ctx.imgId, b.dataset.zone);
});
// Bouton d'envoi du zoom : élément en fin du tier (ou des Non placés), même enregistrement que le
// glisser-déposer (annulable, groupe seul) ; affichage patché selon le mode.
function _tlZoomPlace(tlId, imgId, zoneId) {
  const tl = tlState.tierlists.find(t => t.id === tlId);
  if (!tl || tl.isTemplate || tl.archived) return;
  const tier = zoneId === '__unplaced__' ? null : tl.tiers.find(t => t.id === zoneId);
  if (!tier && zoneId !== '__unplaced__') return;
  const from = _tlLocateImage(tl, imgId);
  if (!from || from.zone === zoneId) return;
  _tlPushUndoOp({ tierlistId: tl.id, type: 'moveImage', imgId, fromZone: from.zone, fromIndex: from.index });
  _tlRemoveImageFromAllZones(tl, imgId);
  (tier ? tier.items : tl.unplaced).push(imgId);
  tlTouchFolderChain(_tlEffectiveFolderId(tl));
  tlSaveGroup(_tlGroupRoot(tl).id);
  if (_tlCurrentMode() === 'compare') {
    if (!_tlPatchCompareImageMove(tl, from.zone, zoneId)) _tlRefreshCompareView();
    if (tier) _tlRevealPlacedInCompare(tl.id, imgId); // entièrement visible (cf _tlRevealPlacedCard)
    return;
  }
  if (tl !== tlActiveTierlist()) return;
  if (!_tlMoveImageCard(tl, imgId, from.zone, zoneId) && !_tlPatchImageMove(tl, from.zone, zoneId)) tlRender(true);
  if (_tlSlideshowTlId === tl.id) {
    if (tier) _tlSlideshowRevealId = imgId; // rendu entièrement visible (cf _tlSlideshowMarkCard)
    _tlRenderSlideshow(tl);
  } else if (tier) {
    _tlRevealPlacedInTiers(imgId); // entièrement visible (cf _tlRevealPlacedCard)
  }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') _tlCloseImgZoom();
});

// ── Mode comparaison (overlay interne) ────────────────────────
let _tlCompareTierlists = null; // dernière liste rendue, pour re-render au changement de taille
let _tlCompareImgSize = 100;
let _tlCompareHighlightImgId = null; // élément en surbrillance dans toutes les colonnes (clic gauche)
let _tlCompareDragImgId = null;      // id de l'image en cours de glisser-déposer
let _tlCompareDragTlId = null;       // tierlist d'origine du drag (jamais de drop inter-liste)

function _tlRenderCompareView(tls) {
  const container = document.getElementById('tl-compare-view');
  if (!container) return;
  if (tls) _tlCompareTierlists = tls;
  else tls = _tlCompareTierlists;
  if (!tls) return;

  // Défilements gardés (vue, chaque colonne, chaque tier en rangée unique) : un rendu ne doit jamais
  // ramener l'utilisateur en haut / au début.
  const prevLeft = container.scrollLeft;
  const prevScroll = new Map();
  container.querySelectorAll('.tl-compare-column').forEach(col => prevScroll.set(col.dataset.tlId, col.scrollTop));
  container.querySelectorAll('.tl-tier-images').forEach(d => { if (d.scrollLeft) prevScroll.set(d.dataset.tlId + '|' + d.dataset.tierId, d.scrollLeft); });

  container.classList.remove('hidden');
  container.innerHTML = '';
  tls.forEach(tl => {
    const col = document.createElement('div');
    col.className = 'tl-compare-column';
    col.dataset.tlId = tl.id;

    const title = document.createElement('h3');
    title.className = 'tl-compare-column-title';
    title.textContent = tl.name;
    col.appendChild(title);

    const imgSize = _tlCompareImgSize;

    tl.tiers.forEach(tier => {
      const row = document.createElement('div');
      row.className = 'tl-compare-tier-row';

      const labelCell = document.createElement('div');
      labelCell.className = 'tl-tier-label-cell';
      labelCell.style.background = tier.color;
      const labelText = document.createElement('span');
      labelText.className = 'tl-tier-label-text';
      labelText.textContent = tier.label;
      labelCell.appendChild(labelText);
      row.appendChild(labelCell);

      const imgsDiv = document.createElement('div');
      imgsDiv.className = 'tl-tier-images';
      imgsDiv.dataset.tierId = tier.id;
      imgsDiv.dataset.tlId = tl.id;
      imgsDiv.addEventListener('dragover', e => _tlCompareDragOver(e, tl.id));
      imgsDiv.addEventListener('dragleave', _tlCompareDragLeave);
      imgsDiv.addEventListener('drop', e => _tlCompareDrop(e, tl, tier.id));
      tier.items.forEach(imgId => {
        const img = tlFindImage(tl, imgId);
        if (img) imgsDiv.appendChild(_tlBuildCompareImgCard(tl, img, imgSize));
      });
      row.appendChild(imgsDiv);

      col.appendChild(row);
    });

    container.appendChild(col);
  });
  container.scrollLeft = prevLeft;
  container.querySelectorAll('.tl-compare-column').forEach(col => {
    if (prevScroll.has(col.dataset.tlId)) col.scrollTop = prevScroll.get(col.dataset.tlId);
  });
  container.querySelectorAll('.tl-tier-images').forEach(d => {
    const left = prevScroll.get(d.dataset.tlId + '|' + d.dataset.tierId);
    if (left) d.scrollLeft = left;
  });
  // root: container (pas document) — sans ça, createIcons() re-scanne TOUTE la page à chaque appel ;
  // ici c'est particulièrement coûteux car le slider de taille (_tlWireImgSizeControls) rappelle
  // cette fonction jusqu'à 60x/seconde pendant le glissement (même piège déjà corrigé sur
  // _tlPatchImageMove, cf commentaire là-bas — container suffit, aucune icône hors de lui ne change ici).
  if (window.lucide) lucide.createIcons({ root: container });
}

// Redessine la Comparaison affichée avec l'état actuel (appelé par tlRender : modif locale, annulation,
// ou modif d'un autre utilisateur reçue de Firebase). Listes re-résolues par id ; nouvelles listes du
// groupe ajoutées au menu Listes (non cochées). Glisser-déposer en cours : reporté à sa fin.
let _tlCompareRenderPending = false;
function _tlRefreshCompareView() {
  if (_tlCompareDragImgId) { _tlCompareRenderPending = true; return; }
  _tlCompareRenderPending = false;
  const tl = tlActiveTierlist();
  if (tl && !tl.archived) {
    const members = _tlGetGroupMembers(tl).filter(m => !m.isTemplate && !m.archived);
    if (members.length) _tlCompareGroupMembers = members;
  }
  const tls = (_tlCompareSelectedIds || []).map(id => tlState.tierlists.find(t => t.id === id && !t.archived)).filter(Boolean);
  _tlRenderCompareView(tls);
}

// Carte en mode comparaison : pas de renommage/suppression (contrairement à l'éditeur normal),
// mais interactive — clic gauche = surbrillance croisée, double-clic = scroll auto vers l'élément
// dans les autres colonnes, glisser-déposer = réordonner/changer de tier DANS la même liste.
function _tlBuildCompareImgCard(tl, img, size) {
  const card = tlBuildImgCard(tl, img, size, true);
  card.classList.remove('tl-img-card--highlight'); // pas de cadre blanc "à placer" en Comparaison
  card.classList.toggle('tl-compare-highlight', img.id === _tlCompareHighlightImgId);
  card.draggable = true;
  card.title = img.name + '\nClic gauche : surligner dans toutes les listes · Double-clic : localiser · Glisser pour réordonner';

  card.addEventListener('click', e => {
    e.stopPropagation();
    _tlCompareHighlightImgId = (_tlCompareHighlightImgId === img.id) ? null : img.id;
    _tlApplyCompareHighlight();
    // Sélectionné : rendu visible dans toutes les listes (défilement auto si besoin).
    if (_tlCompareHighlightImgId) _tlCompareScrollToImg(img.id);
  });
  card.addEventListener('dblclick', e => {
    e.stopPropagation();
    _tlCompareHighlightImgId = img.id;
    _tlApplyCompareHighlight();
    _tlCompareScrollToImg(img.id);
  });
  card.addEventListener('dragstart', e => {
    _tlCompareDragImgId = img.id;
    _tlCompareDragTlId = tl.id;
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => card.classList.add('dragging'), 0);
  });
  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    _tlCompareDragImgId = null;
    _tlCompareDragTlId = null;
    tlClearDropBefore();
    _tlClearDragSourceHidden();
    document.querySelectorAll('.tl-compare-view .tl-tier-images.drag-over').forEach(z => z.classList.remove('drag-over'));
    if (_tlCompareRenderPending) _tlRefreshCompareView(); // modif reçue pendant le glisser
  });

  return card;
}

function _tlApplyCompareHighlight() {
  document.querySelectorAll('#tl-compare-view .tl-img-card').forEach(card => {
    card.classList.toggle('tl-compare-highlight', card.dataset.imgId === _tlCompareHighlightImgId);
  });
}

// Scrolle chaque colonne où l'élément n'est pas déjà visible jusqu'à sa carte.
// Défilement calculé colonne par colonne (scrollTo) et non scrollIntoView : plusieurs scrollIntoView
// doux lancés en même temps dans des colonnes différentes peuvent s'annuler entre eux. Zone visible
// = sous le titre collant de la colonne ; carte cachée par la recherche ignorée.
function _tlCompareScrollToImg(imgId) {
  document.querySelectorAll('#tl-compare-view .tl-compare-column').forEach(col => {
    const card = col.querySelector(`.tl-img-card[data-img-id="${CSS.escape(imgId)}"]`);
    if (!card || card.classList.contains('tl-search-hidden')) return;
    const colRect = col.getBoundingClientRect();
    const top = colRect.top + (col.querySelector(':scope > .tl-compare-column-title')?.offsetHeight || 0);
    const cardRect = card.getBoundingClientRect();
    if (cardRect.top < top || cardRect.bottom > colRect.bottom) {
      // Centrée dans la partie visible de la colonne.
      const delta = (cardRect.top + cardRect.height / 2) - (top + colRect.bottom) / 2;
      col.scrollTo({ top: col.scrollTop + delta, behavior: 'smooth' });
    }
    // Coupée sur le côté (tier en "Rangée unique") : défilement horizontal du tier seul
    const zone = card.closest('.tl-tier-images');
    if (!zone || zone.scrollWidth <= zone.clientWidth) return;
    const zoneRect = zone.getBoundingClientRect();
    if (cardRect.left < zoneRect.left) zone.scrollBy({ left: cardRect.left - zoneRect.left - 8, behavior: 'smooth' });
    else if (cardRect.right > zoneRect.right) zone.scrollBy({ left: cardRect.right - zoneRect.right + 8, behavior: 'smooth' });
  });
}

// Glisser-déposer en mode comparaison : réutilise le même calcul de position que l'éditeur normal
// (_tlComputeDropIndex) mais jamais entre deux tierlists différentes de la comparaison — le drop
// est ignoré si la zone survolée/déposée n'appartient pas à la tierlist d'origine du drag.
function _tlCompareDragOver(e, zoneTlId) {
  if (!_tlCompareDragImgId || zoneTlId !== _tlCompareDragTlId) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const zone = e.currentTarget;
  zone.classList.add('drag-over');

  const sourceCard = document.querySelector(`#tl-compare-view .tl-img-card[data-img-id="${_tlCompareDragImgId}"]`);
  if (sourceCard) sourceCard.classList.add('drag-source-hidden');

  const { idx, cards } = _tlComputeDropIndex(zone, _tlCompareDragImgId, e.clientX, e.clientY);
  let placeholder = zone.querySelector('.tl-drop-placeholder');
  if (!placeholder) {
    placeholder = document.createElement('div');
    placeholder.className = 'tl-drop-placeholder';
  } else if (placeholder.parentElement !== zone) {
    placeholder.remove();
  }
  const refCard = cards[0] || zone.querySelector('.tl-img-card');
  if (refCard) {
    const size = refCard.getBoundingClientRect();
    placeholder.style.width = size.width + 'px';
    placeholder.style.height = size.height + 'px';
  }
  const refNode = cards[idx] || null;
  if (placeholder.nextSibling !== refNode || placeholder.parentElement !== zone) {
    zone.insertBefore(placeholder, refNode);
  }
}

function _tlCompareDragLeave(e) {
  e.currentTarget.classList.remove('drag-over');
  if (!e.currentTarget.contains(e.relatedTarget)) tlClearDropBefore();
}

// Reconstruit uniquement les 2 zones (source + destination) de la colonne comparaison concernée
// par un déplacement d'image, au lieu de tout _tlRenderCompareView (toutes les tierlists comparées
// × tous leurs tiers) — même principe que _tlPatchImageMove côté éditeur normal. Retourne false si
// une des deux zones n'est pas trouvée dans le DOM (l'appelant retombe alors sur le rendu complet).
function _tlPatchCompareImageMove(tl, fromTierId, toTierId) {
  const col = document.querySelector(`.tl-compare-column[data-tl-id="${tl.id}"]`);
  if (!col) return false;
  const imgSize = _tlCompareImgSize;

  const patchZone = (tierId) => {
    const tier = tl.tiers.find(t => t.id === tierId);
    const imgsDiv = col.querySelector(`.tl-tier-images[data-tier-id="${tierId}"]`);
    if (!tier || !imgsDiv) return false;
    const left = imgsDiv.scrollLeft; // défilement horizontal gardé (rangée unique)
    imgsDiv.innerHTML = '';
    tier.items.forEach(imgId => {
      const img = tlFindImage(tl, imgId);
      if (img) imgsDiv.appendChild(_tlBuildCompareImgCard(tl, img, imgSize));
    });
    if (left) imgsDiv.scrollLeft = left;
    return true;
  };

  if (!patchZone(fromTierId)) return false;
  if (toTierId !== fromTierId && !patchZone(toTierId)) return false;
  if (window.lucide) lucide.createIcons({ root: col });
  return true;
}

function _tlCompareDrop(e, tl, targetTierId) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  tlClearDropBefore();
  const imgId = _tlCompareDragImgId;
  if (!imgId || _tlCompareDragTlId !== tl.id) return;

  const from = _tlLocateImage(tl, imgId);
  if (from) _tlPushUndoOp({ tierlistId: tl.id, type: 'moveImage', imgId, fromZone: from.zone, fromIndex: from.index });

  _tlRemoveImageFromAllZones(tl, imgId);
  const tier = tl.tiers.find(t => t.id === targetTierId);
  if (!tier) return;
  const imgsDiv = e.currentTarget;
  const { idx: dropIdx, cards: dropCards } = _tlComputeDropIndex(imgsDiv, imgId, e.clientX, e.clientY);
  tier.items.splice(_tlTierInsertIdx(tier, dropIdx, dropCards), 0, imgId);

  tlTouchFolderChain(_tlEffectiveFolderId(tl));
  tlSaveGroup(_tlGroupRoot(tl).id); // groupe seul, jamais l'index : cf tlDrop
  // Modif reçue pendant le glisser (rendu reporté) : tout redessiner maintenant.
  if (_tlCompareRenderPending) { _tlCompareDragImgId = null; _tlRefreshCompareView(); _tlRevealPlacedInCompare(tl.id, imgId); return; }
  // Patch ciblé (2 zones de la colonne concernée) au lieu de reconstruire toutes les colonnes
  // comparées — from peut être '__unplaced__' (image jamais placée avant le drag), zone absente
  // du DOM en mode comparaison : _tlPatchCompareImageMove retombe alors sur le rendu complet.
  if (!(from && _tlPatchCompareImageMove(tl, from.zone, targetTierId))) _tlRenderCompareView(null);
  _tlRevealPlacedInCompare(tl.id, imgId); // entièrement visible (cf _tlRevealPlacedCard)
}

const tlCompareShowLabelsToggle = document.getElementById('tl-compare-show-labels-toggle');
if (tlCompareShowLabelsToggle) {
  tlCompareShowLabelsToggle.addEventListener('click', () => {
    const currentlyShown = _tlLocalShowLabels !== null ? _tlLocalShowLabels : true;
    _tlLocalShowLabels = !currentlyShown;
    _tlUpdateShowLabelsBtn(_tlLocalShowLabels);
    saveUserPrefs({ tlShowLabels: _tlLocalShowLabels });
    _tlRenderCompareView(null);
  });
}

// Peuple la zone "non placées" (vide-la d'abord). Factorisé pour être réutilisé par le patch
// ciblé de tlDrop (_tlPatchImageMove), voir _tlFillTierImagesDiv pour le même principe côté tiers.
// La barre d'ajout de texte sert aussi de recherche (voir tlAddTextInput 'input' listener) : ne
// filtre que l'affichage de la zone non placées, jamais tl.unplaced lui-même.
// Ids de "non placés" dans l'ordre d'affichage (tri, élément encadré en tête, filtre de recherche) —
// partagé par _tlFillUnplacedZone et _tlMoveImageCard pour qu'ils voient toujours le même ordre.
function _tlUnplacedVisibleIds(tl) {
  const searchText = _searchNorm(tlAddTextInput.value.trim());
  const sorted = _tlGetSortedUnplaced(tl);
  // Élément encadré (cf _tlSetImageToPlace) : toujours en tête, quel que soit le tri (affichage seul).
  const hlId = _tlHighlightedImgId(tl);
  const hlIdx = hlId ? sorted.indexOf(hlId) : -1;
  if (hlIdx > 0) { sorted.splice(hlIdx, 1); sorted.unshift(hlId); }
  return searchText
    ? sorted.filter(imgId => {
        const img = tlFindImage(tl, imgId);
        return img && _searchNorm(img.name).includes(searchText);
      })
    : sorted;
}

// Bouton de tri des Non placés : largeur fixe = celle du mode au libellé le plus long (le bouton ne
// change pas de taille selon le tri choisi). Mesuré une seule fois sur des clones invisibles (le
// bouton lui-même peut être masqué au premier rendu) ; réessayé tant que la mesure échoue.
let _tlUnplacedSortBtnWidth = 0;
function _tlFixUnplacedSortBtnWidth() {
  if (_tlUnplacedSortBtnWidth || !window.lucide || !tlUnplacedSortBtn) return;
  let max = 0;
  _TL_UNPLACED_SORT_MODES.forEach(([, label, icon]) => {
    const clone = document.createElement('button');
    clone.className = tlUnplacedSortBtn.className;
    clone.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    clone.innerHTML = `<i data-lucide="${icon}"></i> ${label}`;
    document.body.appendChild(clone);
    lucide.createIcons({ root: clone });
    max = Math.max(max, clone.getBoundingClientRect().width);
    clone.remove();
  });
  if (max > 0) {
    _tlUnplacedSortBtnWidth = Math.ceil(max);
    tlUnplacedSortBtn.style.minWidth = _tlUnplacedSortBtnWidth + 'px';
  }
}

function _tlFillUnplacedZone(tl, imgSize) {
  // Même liste : défilement gardé (cf tlRenderTiers).
  const prevTop = tlUnplacedZone._tlRenderedTlId === tl.id ? tlUnplacedZone.scrollTop : 0;
  tlUnplacedZone.innerHTML = '';
  _setSortBtn(tlUnplacedSortBtn, _tlUnplacedSortMode(tl), _TL_UNPLACED_SORT_MODES);
  _tlFixUnplacedSortBtnWidth();
  const visibleIds = _tlUnplacedVisibleIds(tl);
  if (tl.unplaced.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'tl-unplaced-hint';
    hint.textContent = 'Dépose des images ici ou importe-en';
    tlUnplacedZone.appendChild(hint);
  } else if (visibleIds.length === 0) {
    const hint = document.createElement('div');
    hint.className = 'tl-unplaced-hint';
    hint.textContent = 'Aucun résultat.';
    tlUnplacedZone.appendChild(hint);
  } else {
    visibleIds.forEach(imgId => {
      const img = tlFindImage(tl, imgId);
      if (img) tlUnplacedZone.appendChild(tlBuildImgCard(tl, img, imgSize, false, true));
    });
  }
  tlUnplacedZone._tlRenderedTlId = tl.id;
  if (prevTop) tlUnplacedZone.scrollTop = prevTop;
}

// Recalcule uniquement le texte du compteur "X / Y" — factorisé pour le patch ciblé.
function _tlUpdateUnplacedCount(tl) {
  const tlOwnUnplacedCount = tl.unplaced.length;
  const tlOwnTotal = tlOwnUnplacedCount + tl.tiers.reduce((sum, t) => sum + t.items.length, 0);
  tlUnplacedCount.textContent = '(' + tlOwnUnplacedCount + '/' + tlOwnTotal + ')';
}

function tlRenderUnplaced(tl) {
  const imgSize = _tlLocalUnplacedImgSize !== null ? _tlLocalUnplacedImgSize : _tlClampImgSize(tl.imgSize);
  _tlFillUnplacedZone(tl, imgSize);
  _tlUpdateUnplacedCount(tl);
  if (window.lucide) lucide.createIcons({ root: tlUnplacedZone });
}

function _tlShowImportMenu(anchorEl) {
  const { addItem } = _tlMakeCtxMenu(anchorEl, null);
  addItem('import', 'Importer des fichiers', false, () => tlFileInput.click());
  addItem('square-mouse-pointer', 'Coller depuis le presse-papier', false, () => _tlPasteFromClipboard(tlActiveTierlist()));
}

function _tlPasteFromClipboard(tl) {
  if (!tl) return;
  navigator.clipboard.read().then(async items => {
    const imageItems = items.filter(item => item.types.some(t => t.startsWith('image/')));
    if (imageItems.length === 0) { uiAlert('Aucune image dans le presse-papier.'); return; }
    const maxImages = await _tlEnsureCapacity(tl, imageItems.length);
    tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await (cf. tlCopy/tlDelete)
    const root = _tlGroupRoot(tl);
    if (!root.images) root.images = [];
    if (root.images.length >= maxImages) {
      uiAlert(`Limite atteinte — maximum ${maxImages} éléments par groupe.`, 'Limite atteinte'); return;
    }
    const now = new Date();
    const addedImgs = [];
    const promises = imageItems.map(item => {
      const type = item.types.find(t => t.startsWith('image/'));
      return item.getType(type).then(blob => {
        const name = `capture_${now.getHours()}h${String(now.getMinutes()).padStart(2,'0')}`;
        return _tlCompressToBase64(blob).then(src => {
          if (root.images.length >= maxImages) return;
          if (root.images.some(i => i.src === src)) return;
          const img = { id: uid(), src, name, updatedAt: Date.now() };
          _tlSrcCache[img.id] = src;
          _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'addImage', imgId: img.id });
          root.images.push(img);
          _tlGetGroupMembers(tl).forEach(member => {
            if (!member.unplaced.includes(img.id)) member.unplaced.push(img.id);
          });
          addedImgs.push(img);
        });
      });
    });
    Promise.all(promises).then(() => {
      tlSave(root.id); tlRender();
      _tlNameNewImgsSequentially(tl, addedImgs);
    }).catch(e => {
      console.warn('TL clipboard paste error:', e);
      uiAlert('Impossible de lire le presse-papier. Essaie Ctrl+V à la place.', 'Presse-papier');
    });
  }).catch(() => uiAlert('Impossible de lire le presse-papier. Essaie Ctrl+V à la place.', 'Presse-papier'));
}

function tlBuildImgCard(tl, img, size, readOnly = false, isUnplacedZone = false) {
  const card = document.createElement('div');
  card.className = 'tl-img-card';
  if (!readOnly && img.id === _tlSelectedImgId) card.classList.add('selected');
  if (img.id === _tlHighlightedImgId(tl)) {
    card.classList.add('tl-img-card--highlight');
    if (_tlHighlightAllPlaced(tl)) card.classList.add('tl-highlight-done');
  }
  card.draggable = !readOnly;
  card.dataset.imgId = img.id;
  card.dataset.searchName = _searchNorm(img.name); // recherche dans les tiers (cf _tlApplyTierSearch)
  if (!isUnplacedZone && _tlTierSearchText && !card.dataset.searchName.includes(_tlTierSearchText)) card.classList.add('tl-search-hidden');
  // Diaporama : élément affiché à droite, déjà placé → cadre jaune dans son tier (cf _tlSlideshowMarkCard)
  if (!isUnplacedZone && _tlSlideshowTlId === tl.id && img.id === _tlSlideshowIds[_tlSlideshowIdx]) card.classList.add('tl-compare-highlight');
  card.title = readOnly ? img.name : img.name + '\nClic gauche : sélectionner (Suppr pour supprimer) · Glisser pour déplacer · Clic droit : renommer / supprimer';

  if (!readOnly) {
    card.addEventListener('click', e => {
      e.stopPropagation();
      // Diaporama : clic sur un élément d'un tier = l'afficher à droite (cf _tlSlideshowJumpTo).
      if (!isUnplacedZone && _tlSlideshowTlId === tl.id) _tlSlideshowJumpTo(tl, img.id);
      // Simple bascule de classe CSS ciblée au lieu d'un tlRender() complet : la sélection ne
      // change rien d'autre dans le DOM (confirmé dans tlBuildImgCard, aucun autre élément ne
      // dépend de _tlSelectedImgId), donc reconstruire tous les tiers pour ça est inutile.
      _tlSelectedImgId = (_tlSelectedImgId === img.id) ? null : img.id;
      // Toutes les cartes encore sélectionnées (pas seulement la première trouvée par identifiant)
      document.querySelectorAll('.tl-img-card.selected').forEach(c => { if (c !== card) c.classList.remove('selected'); });
      card.classList.toggle('selected', _tlSelectedImgId === img.id);
      // Diaporama : l'élément affiché en grand suit la sélection (cf _tlRenderSlideshow).
      document.querySelectorAll('#tl-slideshow-stage .tl-slideshow-item:not(.tl-slideshow-item--out)').forEach(el =>
        el.classList.toggle('tl-slideshow-item--selected', !!_tlSelectedImgId && _tlSlideshowIds[_tlSlideshowIdx] === _tlSelectedImgId));
    });

    card.addEventListener('dragstart', e => {
      tlDragImgId = img.id;
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => card.classList.add('dragging'), 0);
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      tlDragImgId = null;
      tlClearDropBefore();
      _tlClearDragSourceHidden();
    });

    // Double-clic (non-placés OU tiers : déjà placé chez soi ne veut pas dire chez les autres) :
    // encadre l'élément pour tout le groupe (ou retire le cadre).
    if (!tl.isTemplate) {
      card.addEventListener('dblclick', e => {
        e.stopPropagation();
        _tlSetImageToPlace(tl, img.id);
      });
    }
  }

  const isText = (img.type || 'image') === 'text';
  if (isText) {
    card.classList.add('tl-img-card--text');
    const textEl = document.createElement('div');
    textEl.className = 'tl-text-card-content';
    // Hauteur au strict minimum (celle du texte) : seule la largeur suit le slider Taille.
    textEl.style.width = size + 'px';
    textEl.style.background = img.color || '#3a3a42';
    textEl.textContent = img.name;
    card.appendChild(textEl);
  } else {
    const imgEl = document.createElement('img');
    imgEl.src = img.src;
    imgEl.style.width = size + 'px';
    imgEl.style.height = size + 'px';
    imgEl.draggable = false;
    card.appendChild(imgEl);

    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'tl-img-zoom-btn';
    zoomBtn.draggable = false;
    zoomBtn.title = 'Agrandir l\'image';
    zoomBtn.innerHTML = '<i data-lucide="zoom-in"></i>';
    zoomBtn.addEventListener('click', e => {
      e.stopPropagation();
      _tlOpenImgZoom(img, tl);
    });
    zoomBtn.addEventListener('mousedown', e => e.stopPropagation());
    zoomBtn.addEventListener('dragstart', e => { e.preventDefault(); e.stopPropagation(); });
    card.appendChild(zoomBtn);
  }

  const _showLbls = isUnplacedZone
    ? (_tlLocalUnplacedShowLabels !== null ? _tlLocalUnplacedShowLabels : !!tl.showLabels)
    : (_tlLocalShowLabels !== null ? _tlLocalShowLabels : !!tl.showLabels);
  if (_showLbls && !isText) {
    const label = document.createElement('div');
    label.className = 'tl-img-label';
    label.style.width = size + 'px';
    label.textContent = img.name;
    if (!readOnly) {
      label.title = 'Clic gauche : renommer (double-clic : tout sélectionner) · Clic droit : options';
      let _imgRenameClickTimer = null;
      label.addEventListener('click', e => {
        e.stopPropagation();
        if (_imgRenameClickTimer) { clearTimeout(_imgRenameClickTimer); _imgRenameClickTimer = null; return; }
        const caretOffset = _tlCaretOffsetFromClick(label, e.clientX, e.clientY);
        _imgRenameClickTimer = setTimeout(() => {
          _imgRenameClickTimer = null;
          _tlInlineRenameImg(label, tl, img, size, caretOffset);
        }, 220);
      });
      label.addEventListener('dblclick', e => {
        e.stopPropagation();
        if (_imgRenameClickTimer) { clearTimeout(_imgRenameClickTimer); _imgRenameClickTimer = null; }
        _tlInlineRenameImg(label, tl, img, size, null);
      });
    }
    card.appendChild(label);
  }

  if (!readOnly) {
    card.addEventListener('contextmenu', e => {
      e.preventDefault();
      e.stopPropagation();
      _tlShowImgCtxMenu(e, tl, img);
    });
  }

  return card;
}

// ── Renommage inline image ────────────────────────────────────────────────────
function _tlInlineRenameImg(labelEl, tl, img, size, caretOffset) {
  const input = document.createElement('input');
  input.type = 'text';
  input.value = img.name;
  input.className = 'tl-img-label-input';
  input.style.width = size + 'px';
  labelEl.replaceWith(input);
  input.focus();
  if (caretOffset !== null && caretOffset !== undefined) input.setSelectionRange(caretOffset, caretOffset);
  else input.select();

  const commit = () => {
    img = tlFindImage(tl, img.id) || img; // re-résolu par id, même raison que _tlInlineRenameTier
    const newName = input.value.trim();
    if (newName && newName !== img.name) {
      _tlPushUndoOp({ tierlistId: tl.id, groupRootId: _tlGroupRoot(tl).id, type: 'renameImage', imgId: img.id, oldName: img.name });
      img.name = newName;
      img.updatedAt = Date.now();
      tlSave(_tlGroupRoot(tl).id);
    }
    tlRender();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { input.removeEventListener('blur', commit); tlRender(); }
  });
}

// ── Menu contextuel image ─────────────────────────────────────────────────────
function _tlShowImgCtxMenu(e, tl, img) {
  const { addItem } = _tlMakeCtxMenu(null, e);
  const isText = (img.type || 'image') === 'text';
  if (!isText) addItem('zoom-in', 'Zoomer', false, () => _tlOpenImgZoom(img, tl));
  addItem('pencil', 'Renommer', false, () => tlOpenRenameImg(tl, img));
  // Élément texte : même sélecteur de fichier — la carte devient une image, le texte devient son nom.
  addItem(isText ? 'image-plus' : 'image-up', isText ? 'Associer une image' : 'Remplacer l\'image', false, () => tlOpenReplaceImage(tl, img));
  addItem('x', 'Supprimer', true, () => tlDeleteImage(tl, img.id));
}

// ── Recherche d'image ─────────────────────────────────────────────────────────
function tlFindImage(tl, imgId) {
  return _tlGetGroupImages(tl).find(i => i.id === imgId) || null;
}

// ── Actions sur les tierlists ─────────────────────────────────────────────────
function tlCreate(name, folderId, isTemplate = false, presetId = null) {
  const tl = tlDefaultTierlist(name, isTemplate);
  if (folderId) tl.folderId = folderId;
  if (presetId) {
    const preset = tlGetAllPresets().find(p => p.id === presetId);
    if (preset) tl.tiers = preset.tiers.map(t => ({ id: uid(), label: t.label, color: t.color, items: [] }));
  }
  tlState.tierlists.push(tl);
  _tlLocalActiveTierlistId = tl.id;
  _tlLocalNoSelection = false;
  saveUserPrefs({ tlActiveTierlistId: tl.id, tlNoSelection: false });
  _tlUnarchiveFolderChain(tl.folderId); // créer dans un dossier archivé le désarchive
  tlTouchFolderChain(tl.folderId);
  tlSave(tl.id); // nouvelle tierlist = nouveau groupe (sa propre root)
  tlRender();
  return tl;
}

async function tlSwitch(id, allowDeselect = true) {
  if (_tlLocalActiveTierlistId === id) {
    if (!allowDeselect) return; // groupe : une bulle reste toujours sélectionnée
    _tlLocalActiveTierlistId = null;
    _tlLocalNoSelection = true;
    saveUserPrefs({ tlActiveTierlistId: null, tlNoSelection: true });
    _tlUpdateActiveGroupSubscription();
  } else {
    _tlLocalActiveTierlistId = id;
    _tlLocalNoSelection = false;
    saveUserPrefs({ tlActiveTierlistId: id, tlNoSelection: false });
    const tl = tlState.tierlists.find(t => t.id === id);
    if (tl) await _tlEnsureGroupLoaded(_tlGroupRoot(tl).id);
    _tlUpdateActiveGroupSubscription();
  }
  tlSave();
  // Page Tier List cachée (clic depuis Dossiers) : rendu fait par le _switchPage('tierlist') qui suit.
  _tlRenderIfVisible();
}

// async : un seul groupe concerné (_tlGroupRoot(tl).id) — le charger d'abord garantit que le snapshot
// envoyé à la corbeille (entry.data) contient les vraies données (tiers/unplaced), pas des tableaux
// vides, même si la tierlist n'a jamais été ouverte cette session (cf. plan §5 point 4).
async function tlDelete(id) {
  let tl = tlState.tierlists.find(t => t.id === id);
  if (!tl) return;
  await _tlEnsureGroupLoaded(_tlGroupRoot(tl).id);
  // Re-résoudre après l'await : un snapshot peut avoir remplacé l'objet (jamais de mutation in-place,
  // cf. _tlStartTierlistListeners) — cf. commentaire équivalent dans tlCopy.
  tl = tlState.tierlists.find(t => t.id === id) || tl;
  const effectiveFolderId = _tlEffectiveFolderId(tl);
  tlTouchFolderChain(effectiveFolderId);
  // Suppression d'un template : cascade sur toutes ses tierlists générées, chacune sa propre entrée de corbeille
  const cascaded = tl.isTemplate ? tlState.tierlists.filter(t => t.templateId === id) : [];
  await tlTrashPush({ type: 'tierlist', data: tl, folderId: effectiveFolderId });
  for (const t of cascaded) await tlTrashPush({ type: 'tierlist', data: t, folderId: _tlEffectiveFolderId(t) });
  const removedIds = new Set([id, ...cascaded.map(t => t.id)]);
  tlState.tierlists = tlState.tierlists.filter(t => !removedIds.has(t.id));
  if (removedIds.has(_tlLocalActiveTierlistId)) {
    // Priorité au template d'origine (s'il existe encore et n'a pas été supprimé lui-même) plutôt
    // qu'à une tierlist arbitraire — l'utilisateur reste dans le contexte qu'il consultait. S'il n'y
    // a plus de template, on désélectionne et on reste sur ce dossier plutôt que de sauter vers une
    // tierlist sans rapport ailleurs — tlRender() affiche alors l'écran "gros boutons" du dossier actif.
    const template = tl.templateId ? tlState.tierlists.find(t => t.id === tl.templateId && !removedIds.has(t.id)) : null;
    _tlLocalActiveTierlistId = template ? template.id : null;
    _tlLocalNoSelection = !template;
    if (!template) _tlLocalActiveFolderId = effectiveFolderId;
    saveUserPrefs({ tlActiveTierlistId: _tlLocalActiveTierlistId, tlNoSelection: _tlLocalNoSelection, tlActiveFolderId: _tlLocalActiveFolderId });
  }
  if (removedIds.has(state.currentEventTierlistId)) {
    state.currentEventTierlistId = null;
    _bingoSaveIndex(); // currentEventTierlistId vit dans state (bingo), champ d'index pur
  }
  // Ne PAS toucher à tierlist/data/<groupRootId> : la corbeille porte déjà tout le contenu nécessaire
  // en snapshot JS (entry.data) — le noeud data devient orphelin/inutilisé jusqu'à restauration ou
  // vidage définitif de la corbeille (cf. plan §6). Sauf si la tierlist supprimée était sa propre root
  // (groupe entier supprimé) : dans ce cas seul l'index change, le groupe restant est orphelin exprès.
  tlSave();
  tlSaveTrash();
  tlRender();
  tlRenderTrashList();
}

// Convertit une tierlist normale en template : un template n'a jamais d'image classée dans un tier,
// donc toute image déjà placée est renvoyée en zone non placée.
// async : `tl` est presque toujours déjà son propre root (garde !tl.templateId côté menu), mais pas
// garanti déjà chargé si jamais ouverte dans l'éditeur (ex. action lancée depuis un menu contextuel
// sur une tierlist jamais visitée cette session) — cf. plan §5 point 6.
async function tlConvertToTemplate(id) {
  let tl = tlState.tierlists.find(t => t.id === id);
  if (!tl) return;
  await _tlEnsureGroupLoaded(tl.id);
  // Re-résoudre après l'await (cf. commentaire équivalent dans tlCopy/tlDelete).
  tl = tlState.tierlists.find(t => t.id === id) || tl;
  const placedCount = tl.tiers.reduce((n, t) => n + t.items.length, 0);
  if (placedCount > 0) {
    const ok = await uiConfirm(`Convertir "${tl.name}" en template va renvoyer ses ${placedCount} image(s) classée(s) en zone non placée (un template n'a jamais d'image dans un tier). Continuer ?`, { title: 'Convertir en template', okLabel: 'Convertir' });
    if (!ok) return;
    tl = tlState.tierlists.find(t => t.id === id) || tl; // re-résoudre après l'await
  }
  tl.tiers.forEach(t => {
    t.items.forEach(imgId => { if (!tl.unplaced.includes(imgId)) tl.unplaced.push(imgId); });
    t.items = [];
  });
  tl.isTemplate = true;
  tlSave(tl.id);
  tlRender();
}

function tlReset() {
  const tl = tlActiveTierlist();
  if (!tl) return;
  const hasPlaced = tl.tiers.some(tier => tier.items.length > 0);
  if (!hasPlaced) return;
  document.getElementById('tl-modal-confirm-reset').classList.remove('hidden');
}

function _tlDoReset() {
  const tl = tlActiveTierlist();
  if (!tl) return;
  tl.tiers.forEach(tier => {
    tier.items.forEach(imgId => { if (!tl.unplaced.includes(imgId)) tl.unplaced.push(imgId); });
    tier.items = [];
  });
  tlSave(_tlGroupRoot(tl).id);
  tlRender();
}

// async : un seul groupe source (_tlGroupRoot(src).id), à charger avant de lire ses images/tiers.
//
// Correction d'un bug latent (audit de la restructuration Firebase) : copier une tierlist GÉNÉRÉE
// (src.templateId renseigné) clonait jusqu'ici son templateId ET ses images locales (vides, puisque
// seul le root porte réellement `images` — invariant jamais respecté après ce clone : la copie
// restait rattachée au groupe source via templateId, mais avec un tableau `images` orphelin jamais
// nettoyé). Comportement choisi : dupliquer un membre d'un groupe produit désormais une tierlist
// LIBRE indépendante, propriétaire de ses propres images (celles réellement utilisées par src,
// résolues via le pool du groupe) — plus intuitif qu'une entité fantôme partageant le pool source,
// et cohérent avec le fait qu'une copie doit pouvoir être éditée librement sans affecter le groupe
// d'origine.
async function tlCopy(id) {
  let src = tlState.tierlists.find(t => t.id === id);
  if (!src) return;
  await _tlEnsureGroupLoaded(_tlGroupRoot(src).id);
  // Re-résoudre après l'await : un snapshot d'index/groupe peut être arrivé entre-temps et avoir
  // remplacé l'objet dans tlState.tierlists par une nouvelle instance (jamais de mutation in-place,
  // cf. _tlStartTierlistListeners/_tlMergeGroupDataIntoState) — retenir la référence capturée avant
  // l'await risquerait de cloner un objet obsolète, notamment sur les champs lourds (tiers/unplaced).
  src = tlState.tierlists.find(t => t.id === id) || src;
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = uid();
  copy.name = src.name + ' (copie)';
  copy.archived = false;
  copy.softArchived = false;
  const wasGenerated = !copy.isTemplate && !!copy.templateId;
  if (wasGenerated) {
    // Devient une tierlist libre, indépendante du groupe source (cf. commentaire ci-dessus).
    delete copy.templateId;
    copy.isTemplate = false;
    // copy.images (héritage du clone JSON de `src`, qui n'en porte normalement pas) est vide/absent
    // pour un membre généré — on la peuple avec les images réellement référencées par src (pool du
    // groupe), pour qu'elle devienne sa propre source d'images complète et autonome.
    const groupImages = _tlGetGroupImages(src);
    const usedIds = new Set([...(src.unplaced || []), ...(src.tiers || []).flatMap(t => t.items || [])]);
    copy.images = groupImages.filter(img => usedIds.has(img.id)).map(img => ({ ...img }));
  } else {
    copy.images = (copy.images || []).map(img => ({ ...img }));
  }
  // Remap image ids (ids indépendants du groupe source, qu'il s'agisse d'un clone de root ou de la
  // reconstitution ci-dessus pour un membre généré).
  const idMap = {};
  copy.images = copy.images.map(img => {
    const newId = uid();
    idMap[img.id] = newId;
    return { ...img, id: newId };
  });
  // Remap tier ids et items
  copy.tiers = copy.tiers.map(t => ({
    ...t,
    id: uid(),
    items: t.items.map(oid => idMap[oid] || oid),
  }));
  copy.unplaced = (copy.unplaced || []).map(oid => idMap[oid] || oid);
  tlState.tierlists.push(copy);
  _tlLocalActiveTierlistId = copy.id;
  _tlLocalNoSelection = false;
  saveUserPrefs({ tlActiveTierlistId: copy.id, tlNoSelection: false });
  _tlUnarchiveFolderChain(_tlEffectiveFolderId(copy)); // dupliquer dans un dossier archivé le désarchive
  tlTouchFolderChain(_tlEffectiveFolderId(copy));
  tlSave(copy.id); // copy est toujours sa propre root désormais (libre, ou clone direct d'un root)
  tlRender();
}

function tlRename(id, newName) {
  const tl = tlState.tierlists.find(t => t.id === id);
  if (tl && newName.trim()) { tl.name = newName.trim(); tlTouchFolderChain(_tlEffectiveFolderId(tl)); }
  tlSave(); // renommage : champ name (index) seul, groupe inchangé
  tlRender();
}

// ── Actions sur les tiers ─────────────────────────────────────────────────────
function tlAddTier(label, color) {
  const tl = tlActiveTierlist();
  if (!tl) return;
  const newTier = { id: uid(), label, color, items: [] };
  _tlPushUndoOp({ tierlistId: tl.id, type: 'addTier', tierId: newTier.id });
  tl.tiers.push(newTier);
  tlSave(_tlGroupRoot(tl).id);
  tlRender();
}

async function tlDeleteTier(tl, tierId) {
  let tier = tl.tiers.find(t => t.id === tierId);
  if (tier && tier.items.length > 0) {
    const confirmed = await uiConfirm(`Ce tier contient ${tier.items.length} image(s). Les supprimer quand même ? (Elles seront renvoyées dans "Images non placées")`, { title: 'Supprimer le tier', okLabel: 'Supprimer', danger: true });
    if (!confirmed) return;
    tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await
    tier = tl.tiers.find(t => t.id === tierId);
  }
  if (tier) {
    const tierIdx = tl.tiers.findIndex(t => t.id === tierId);
    _tlPushUndoOp({ tierlistId: tl.id, type: 'deleteTier', tier: JSON.parse(JSON.stringify(tier)), index: tierIdx });
    tier.items.forEach(imgId => {
      if (!tl.unplaced.includes(imgId)) tl.unplaced.push(imgId);
    });
  }
  tl.tiers = tl.tiers.filter(t => t.id !== tierId);
  tlSave(_tlGroupRoot(tl).id);
  tlRender();
}

function tlEditTier(tl, tier) {
  tlOpenTierModal({ mode: 'edit', tl, tier });
}

// Remplace entièrement les tiers d'une tierlist/template par une nouvelle liste (label+couleur).
// Les images déjà placées dans les tiers actuels sont renvoyées en zone "non placées" avant remplacement.
async function _tlReplaceTiers(tl, newTiersSpec, confirmMessage) {
  const placedCount = tl.tiers.reduce((n, t) => n + t.items.length, 0);
  if (placedCount > 0) {
    const ok = await uiConfirm(confirmMessage || `Remplacer les tiers va renvoyer ${placedCount} image(s) classée(s) en zone non placée. Continuer ?`, { title: 'Remplacer les tiers', okLabel: 'Remplacer' });
    if (!ok) return false;
    tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await
  }
  _tlPushUndoOp({
    tierlistId: tl.id,
    type: 'replaceTiers',
    oldTiers: JSON.parse(JSON.stringify(tl.tiers)),
    oldUnplaced: [...tl.unplaced],
  });
  tl.tiers.forEach(t => t.items.forEach(imgId => {
    if (!tl.unplaced.includes(imgId)) tl.unplaced.push(imgId);
  }));
  tl.tiers = newTiersSpec.map(t => ({ id: uid(), label: t.label, color: t.color, items: [] }));
  tlSave(_tlGroupRoot(tl).id);
  tlRender();
  return true;
}

function tlApplyPreset(tl, presetId) {
  const preset = tlGetAllPresets().find(p => p.id === presetId);
  if (!preset) return;
  return _tlReplaceTiers(tl, preset.tiers); // Promise<boolean> : false si l'utilisateur annule
}

function tlSaveCurrentAsPreset(tl, name) {
  const trimmed = (name || '').trim();
  if (!trimmed) return;
  const preset = {
    id: uid(),
    name: trimmed,
    tiers: tl.tiers.map(t => ({ label: t.label, color: t.color })),
  };
  if (!Array.isArray(tlState.tierPresets)) tlState.tierPresets = [];
  tlState.tierPresets.push(preset);
  tlSave(); // presets : global, index-only
}

function tlDeletePreset(id) {
  if (String(id).startsWith('__builtin_')) return;
  const preset = (tlState.tierPresets || []).find(p => p.id === id);
  if (preset && preset.protected) return; // Standard/Inversé : ni renommables ni supprimables
  tlState.tierPresets = (tlState.tierPresets || []).filter(p => p.id !== id);
  tlSave(); // presets : global, index-only
}

// async : lit source.tiers (dans data de la source) et écrit dans tl.tiers/unplaced (dans data de la
// cible) — potentiellement deux groupes différents (cf. plan §5 point 7). _tlReplaceTiers reste
// synchrone (données déjà chargées à ce stade).
async function tlImportTiersFrom(tl, sourceTlId) {
  let source = tlState.tierlists.find(t => t.id === sourceTlId);
  if (!source) return false;
  await _tlEnsureGroupsLoaded([_tlGroupRoot(source).id, _tlGroupRoot(tl).id]);
  // Re-résoudre après l'await (cf. commentaire équivalent dans tlCopy/tlDelete) : tl (paramètre) et
  // source peuvent avoir été remplacés par de nouvelles instances entre-temps.
  source = tlState.tierlists.find(t => t.id === sourceTlId) || source;
  tl = tlState.tierlists.find(t => t.id === tl.id) || tl;
  return _tlReplaceTiers(tl, source.tiers.map(t => ({ label: t.label, color: t.color })));
}

// ── Images ────────────────────────────────────────────────────────────────────
// tl.images = [{id, src, name}] — source de vérité pour les images
// tl.unplaced = [id, id, ...] — ids des images non placées dans un tier
// tier.items  = [id, id, ...] — ids des images dans ce tier

function _tlCompressToBase64(file, maxPx = 600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = image;
      if (width > maxPx || height > maxPx) {
        if (width >= height) { height = Math.round(height * maxPx / width); width = maxPx; }
        else { width = Math.round(width * maxPx / height); height = maxPx; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(image, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    image.onerror = reject;
    image.src = url;
  });
}

// Capacité par groupe : 200 éléments par défaut, 500 (TL_MAX_IMAGES_CAP) si l'utilisateur accepte
// de l'augmenter lors d'un ajout qui dépasse (_tlEnsureCapacity). Plus de réglage manuel.
const TL_MAX_IMAGES = 200;
const TL_MAX_IMAGES_CAP = 500;

// Retourne la limite effective du groupe (template + ses tierlists générées)
function tlEffectiveMaxImages(tl) {
  return _tlGetGroupMaxImages(tl);
}

function tlSetMaxImages(tl, value) {
  let n = parseInt(value, 10);
  if (isNaN(n) || n < 1) n = TL_MAX_IMAGES;
  n = Math.min(n, TL_MAX_IMAGES_CAP);
  _tlGroupRoot(tl).maxImagesOverride = n;
  tlSave(); // maxImagesOverride est une méta légère stockée dans l'index (cf. plan §1)
  return n;
}

// Si l'ajout de `incoming` éléments dépasse la limite du groupe, propose de la passer à 500.
// Retourne (Promise) la limite effective après la réponse (inchangée si refus : l'excédent est ignoré).
// Appelants : re-résoudre la tierlist après l'await (cf. uiConfirm).
async function _tlEnsureCapacity(tl, incoming) {
  const max = tlEffectiveMaxImages(tl);
  const total = (_tlGroupRoot(tl).images || []).length + incoming;
  if (total <= max || max >= TL_MAX_IMAGES_CAP) return max;
  if (!await uiConfirm(`Cet ajout dépasse la limite de ${max} éléments (${total} au total).\n\nAugmenter la limite à ${TL_MAX_IMAGES_CAP} éléments ?`, { title: 'Limite d\'éléments', okLabel: 'Augmenter la limite' })) return max;
  tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await
  return tlSetMaxImages(tl, TL_MAX_IMAGES_CAP);
}

async function tlImportImages(files) {
  files = Array.from(files); // copie avant l'await : la FileList (input fichier / dépôt) est vidée juste après l'appel
  let tl = tlActiveTierlist();
  if (!tl) return;
  const maxImages = await _tlEnsureCapacity(tl, files.length);
  tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await (cf. tlCopy/tlDelete)
  const root = _tlGroupRoot(tl);
  if (!root.images) root.images = [];

  const remaining = maxImages - root.images.length;
  if (remaining <= 0) {
    uiAlert(`Limite atteinte — maximum ${maxImages} éléments par groupe.`, 'Limite atteinte');
    return;
  }

  const fileArray = Array.from(files).slice(0, remaining);
  const ignoredByLimit = files.length - fileArray.length;
  let ignoredByDuplicate = 0;

  const processFile = (file) => {
    const name = file.name.replace(/\.[^.]+$/, '');
    return _tlCompressToBase64(file).then(src => {
      if (root.images.some(i => i.src === src)) { ignoredByDuplicate++; return; }
      const img = { id: uid(), src, name, updatedAt: Date.now() };
      _tlSrcCache[img.id] = src;
      _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'addImage', imgId: img.id });
      root.images.push(img);
      _tlGetGroupMembers(tl).forEach(member => {
        if (!member.unplaced.includes(img.id)) member.unplaced.push(img.id);
      });
    });
  };

  Promise.all(fileArray.map(processFile)).then(() => {
    tlTouchFolderChain(_tlEffectiveFolderId(tl));
    tlSave(root.id);
    tlRender();
    const msgs = [];
    if (ignoredByLimit > 0) msgs.push(`${ignoredByLimit} élément${ignoredByLimit > 1 ? 's ignorés' : ' ignoré'} — limite de ${maxImages} éléments atteinte.`);
    if (ignoredByDuplicate > 0) msgs.push(`${ignoredByDuplicate} élément${ignoredByDuplicate > 1 ? 's déjà présents ignorés' : ' déjà présent ignoré'} (doublon).`);
    if (msgs.length) uiAlert(msgs.join('\n'), 'Import');
  }).catch(e => console.warn('TL import error:', e));
}

function tlDeleteImage(tl, imgId) {
  const root = _tlGroupRoot(tl);
  const img = (root.images || []).find(i => i.id === imgId);
  const loc = _tlLocateImage(tl, imgId);
  if (img && loc) {
    _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'deleteImage', img: JSON.parse(JSON.stringify(img)), zone: loc.zone, index: loc.index });
  }
  _tlGetGroupMembers(tl).forEach(member => {
    member.unplaced = member.unplaced.filter(id => id !== imgId);
    member.tiers.forEach(t => { t.items = t.items.filter(id => id !== imgId); });
  });
  if (root.images) root.images = root.images.filter(i => i.id !== imgId);
  tlSave(root.id);
  tlRender();
}

// Remplace la source d'une image existante (garde id/nom/emplacement) sans passer par
// supprimer+réimporter, qui aurait perdu la position de la carte dans son tier.
let _tlReplaceImgContext = null; // { tlId, imgId }
function tlOpenReplaceImage(tl, img) {
  _tlReplaceImgContext = { tlId: tl.id, imgId: img.id };
  document.getElementById('tl-file-input-replace').click();
}
document.getElementById('tl-file-input-replace').addEventListener('change', () => {
  const input = document.getElementById('tl-file-input-replace');
  const file = input.files[0];
  const ctx = _tlReplaceImgContext;
  input.value = '';
  if (!file || !ctx) return;
  const tl = tlState.tierlists.find(t => t.id === ctx.tlId);
  if (!tl) return;
  const root = _tlGroupRoot(tl);
  const img = (root.images || []).find(i => i.id === ctx.imgId);
  if (!img) return;
  _tlCompressToBase64(file).then(src => {
    const wasText = img.type === 'text';
    _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'replaceImage', imgId: img.id, oldSrc: img.src, ...(wasText ? { oldType: 'text', oldColor: img.color } : {}) });
    // Élément texte → image : son texte (img.name) reste tel quel et sert désormais de nom.
    if (wasText) { delete img.type; delete img.color; }
    img.src = src;
    img.updatedAt = Date.now();
    _tlSrcCache[img.id] = src;
    tlSave(root.id);
    tlRender();
  }).catch(e => console.warn('TL replace image error:', e));
});

// ── Drag & drop ───────────────────────────────────────────────────────────────
// Aperçu "temps réel" du dépôt : un vrai élément placeholder (taille de la carte glissée) est
// inséré dans le flux flex de la zone survolée, à la position exacte où l'image atterrirait —
// ça pousse physiquement les cartes voisines, donnant le rendu final avant même de relâcher.
//
// Bug historique (l'image atterrit parfois "un cran à côté" de ce que montrait l'aperçu) : la
// carte source est masquée (.drag-source-hidden) pendant tout le drag pour que le placeholder la
// remplace visuellement. Si cette classe était retirée à CHAQUE dragleave (y compris un simple
// survol transitoire d'une bordure entre deux zones, ou d'un élément adjacent comme le libellé du
// tier), la carte source réapparaissait brièvement dans le DOM juste avant que tlDrop() calcule
// son index final — décalant le résultat d'un cran par rapport à l'aperçu montré l'instant d'avant.
// Le placeholder (juste un indicateur visuel) peut disparaître à chaque dragleave sans risque, mais
// .drag-source-hidden doit rester posé tant que le drag global est actif : il n'est retiré qu'à la
// fin réelle du geste (dragend sur la carte, cf. plus bas), jamais à un dragleave de zone.
function tlClearDropBefore() {
  document.querySelectorAll('.tl-drop-placeholder').forEach(p => p.remove());
}
function _tlClearDragSourceHidden() {
  document.querySelectorAll('.tl-img-card.drag-source-hidden').forEach(c => c.classList.remove('drag-source-hidden'));
}

// Point de calcul UNIQUE de la position de dépose, partagé par l'aperçu (tlDragOver) et le dépôt
// réel (tlDrop) : les deux doivent impérativement voir exactement la même géométrie (mêmes cartes
// exclues, même liste) pour que le résultat final corresponde toujours à ce que l'aperçu montrait.
// Exclut systématiquement le placeholder ET la carte source (identifiée par imgId) — jamais la
// géométrie post-insertion du placeholder, qui serait perturbée par notre propre insertion précédente.
function _tlComputeDropIndex(zone, imgId, clientX, clientY) {
  // Cache : tant que la zone et le jeu de cartes n'ont pas changé depuis le dernier calcul, le
  // placeholder n'a pas bougé dans le DOM (cf. tlDragOver) donc la géométrie des cartes est identique
  // — inutile de refaire un cycle remove/measure/reinsert coûteux à chaque pixel de survol.
  const cached = _tlDropRectsCache;
  if (cached && cached.zone === zone && cached.imgId === imgId) {
    const idx = _tlNearestRowIndex(cached.cards, cached.rects, clientX, clientY);
    return { idx, cards: cached.cards };
  }

  // Le placeholder, une fois inséré dans le DOM par un dragover précédent, pousse physiquement les
  // cartes qui le suivent dans le flux flex-wrap — même en l'excluant de la liste `cards`, leurs
  // getBoundingClientRect() restent décalés par sa présence. Pour mesurer la géométrie EXACTEMENT
  // comme si de rien n'était placé, on le retire du DOM le temps de la mesure, puis on le remet.
  // C'est ce décalage qui causait l'aperçu et le résultat final à diverger malgré des coordonnées
  // souris identiques (confirmé par un test réel : x/y strictement égaux, index différent).
  const placeholder = zone.querySelector('.tl-drop-placeholder');
  const placeholderNext = placeholder ? placeholder.nextSibling : null;
  if (placeholder) placeholder.remove();

  const cards = Array.from(zone.querySelectorAll('.tl-img-card'))
    .filter(c => c.dataset.imgId !== imgId && !c.classList.contains('tl-search-hidden')); // cachées par la recherche : sans position
  const rects = new Map(cards.map(c => [c, c.getBoundingClientRect()]));
  const idx = tlDropInsertIndex(zone, clientX, clientY, cards, rects);

  if (placeholder) zone.insertBefore(placeholder, placeholderNext);

  _tlDropRectsCache = { zone, imgId, cards, rects };
  return { idx, cards };
}

function tlDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  e.currentTarget.classList.add('drag-over');
  const zone = e.currentTarget;

  // Masquer la carte source pendant le survol (elle "quitte" sa position d'origine visuellement)
  if (tlDragImgId) {
    const sourceCard = document.querySelector(`.tl-img-card[data-img-id="${tlDragImgId}"]`);
    if (sourceCard) sourceCard.classList.add('drag-source-hidden');
  }

  const { idx, cards } = _tlComputeDropIndex(zone, tlDragImgId, e.clientX, e.clientY);
  // Ne rien logger ici (un dragover se déclenche des dizaines de fois par seconde) — on mémorise
  // juste le dernier index vu, comparé au moment du drop (seul point où on log, 1 seule ligne).
  window.__TL_DND_LAST_PREVIEW = { idx, cardsCount: cards.length, x: Math.round(e.clientX), y: Math.round(e.clientY) };

  let placeholder = zone.querySelector('.tl-drop-placeholder');
  if (!placeholder) {
    placeholder = document.createElement('div');
    placeholder.className = 'tl-drop-placeholder';
  } else if (placeholder.parentElement !== zone) {
    placeholder.remove();
  }
  const refCard = cards[0] || zone.querySelector('.tl-img-card');
  if (refCard) {
    const size = refCard.getBoundingClientRect();
    placeholder.style.width = size.width + 'px';
    placeholder.style.height = size.height + 'px';
  }
  const refNode = cards[idx] || null;
  // Ne toucher au DOM que si la position cible a réellement changé — réinsérer à la même place à
  // chaque frame de dragover perturbe inutilement le flux flex-wrap et alimente l'oscillation.
  if (placeholder.nextSibling !== refNode || placeholder.parentElement !== zone) {
    zone.insertBefore(placeholder, refNode);
    // Le déplacement du placeholder décale les cartes suivantes dans le flux flex-wrap : le cache
    // de rects n'est plus valide, il sera recalculé au prochain dragover.
    _tlInvalidateDropRectsCache();
  }
}

function tlDragLeave(e) {
  e.currentTarget.classList.remove('drag-over');
  // Ne retirer le placeholder que si on quitte vraiment la zone (pas un survol d'enfant)
  if (!e.currentTarget.contains(e.relatedTarget)) {
    tlClearDropBefore();
    _tlInvalidateDropRectsCache();
  }
}

// Calcule l'index d'insertion dans une zone flex-wrap à partir de la position du curseur.
// `cardsOverride` permet de fournir une liste de cartes déjà filtrée (ex: sans le placeholder
// d'aperçu ni la carte source en cours de drag) pour ne pas fausser le calcul de position.
function tlDropInsertIndex(zone, clientX, clientY, cardsOverride, rectsOverride) {
  const cards = cardsOverride || Array.from(zone.querySelectorAll('.tl-img-card'));
  if (cards.length === 0) return 0;
  const rects = rectsOverride || new Map(cards.map(c => [c, c.getBoundingClientRect()]));
  return _tlNearestRowIndex(cards, rects, clientX, clientY);
}

// Grouper les cartes par ligne (zone en flex-wrap = plusieurs lignes) avant de comparer en X, sinon
// un dépôt à droite de la dernière carte d'une ligne peut être mal interprété comme "avant la
// première carte de la ligne suivante" (bug historique). `rects` : Map<card, DOMRect> précalculée.
function _tlNearestRowIndex(cards, rects, clientX, clientY) {
  if (cards.length === 0) return 0;
  const rows = [];
  cards.forEach((card, i) => {
    const rect = rects.get(card);
    let row = rows.find(r => Math.abs(r.top - rect.top) < rect.height * 0.5);
    if (!row) { row = { top: rect.top, bottom: rect.bottom, cards: [] }; rows.push(row); }
    row.cards.push({ i, rect });
    row.bottom = Math.max(row.bottom, rect.bottom);
  });
  let targetRow = rows[0];
  let bestDist = Infinity;
  rows.forEach(r => {
    const dist = Math.abs(clientY - (r.top + r.bottom) / 2);
    if (dist < bestDist) { bestDist = dist; targetRow = r; }
  });
  for (const { i, rect } of targetRow.cards) {
    if (clientX < rect.left + rect.width / 2) return i;
  }
  return targetRow.cards[targetRow.cards.length - 1].i + 1;
}

// Comme tlDropInsertIndex, mais retourne l'id de l'image affichée juste après le point de dépôt
// (ou null si en fin de liste) plutôt qu'un index brut — nécessaire pour la zone non placée quand
// l'ordre affiché (alpha/date) diffère de l'ordre réel de tl.unplaced (cf. tlDrop).
// `excludeImgId` exclut la carte de l'image en cours de déplacement (cohérence avec l'aperçu de tlDragOver).
function tlDropInsertBeforeId(zone, clientX, clientY, excludeImgId) {
  const { idx, cards } = _tlComputeDropIndex(zone, excludeImgId, clientX, clientY);
  return idx < cards.length ? cards[idx].dataset.imgId : null;
}

// Élément qui vient d'arriver dans un tier (glisser-déposer, bouton d'envoi du zoom) : défilement
// minimal, seulement si nécessaire, pour qu'il soit entièrement visible — vertical dans scroller
// (cadre Tiers, ou colonne en Comparaison, sous son titre collant), horizontal dans la rangée de son
// tier (rangée unique). Le Diaporama a sa propre règle (cf _tlSlideshowMarkCard).
function _tlRevealPlacedCard(scroller, card) {
  if (!card || !card.isConnected) return;
  const m = 6; // petite marge autour de l'élément
  const r = card.getBoundingClientRect();
  if (scroller) {
    const s = scroller.getBoundingClientRect();
    const top = s.top + (scroller.querySelector(':scope > .tl-compare-column-title')?.offsetHeight || 0);
    let dy = 0;
    if (r.bottom > s.bottom - m) dy = r.bottom - s.bottom + m;
    if (r.top - dy < top + m) dy = r.top - top - m;
    if (dy) scroller.scrollBy({ top: dy, behavior: 'smooth' });
  }
  const row = card.closest('.tl-tier-images');
  if (row && row.scrollWidth > row.clientWidth) {
    const rr = row.getBoundingClientRect();
    let dx = 0;
    if (r.right > rr.right - m) dx = r.right - rr.right + m;
    if (r.left - dx < rr.left + m) dx = r.left - rr.left - m;
    if (dx) row.scrollBy({ left: dx, behavior: 'smooth' });
  }
}
// Mode Classique : carte de l'élément dans les tiers.
function _tlRevealPlacedInTiers(imgId) {
  _tlRevealPlacedCard(tlTiersZone, tlTiersZone.querySelector(`.tl-tier-images > .tl-img-card[data-img-id="${CSS.escape(imgId)}"]`));
}
// Mode Comparaison : carte de l'élément dans la colonne de sa liste.
function _tlRevealPlacedInCompare(tlId, imgId) {
  const col = document.querySelector(`#tl-compare-view .tl-compare-column[data-tl-id="${CSS.escape(tlId)}"]`);
  if (col) _tlRevealPlacedCard(col, col.querySelector(`.tl-tier-images > .tl-img-card[data-img-id="${CSS.escape(imgId)}"]`));
}

function tlDrop(e, targetZoneId) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  tlClearDropBefore();
  const imgId = tlDragImgId;
  if (!imgId) return;
  const tl = tlActiveTierlist();
  if (!tl) return;

  const _rootForDrop = _tlGroupRoot(tl);

  if (tl.isTemplate && targetZoneId !== '__unplaced__') return;
  const from = _tlLocateImage(tl, imgId);
  // Tri actif : réordonner à la main dans "non placés" n'a aucun effet visible — rien à sauvegarder.
  if (from && from.zone === '__unplaced__' && targetZoneId === '__unplaced__' && _tlUnplacedSortMode(tl) !== 'manual') return;
  if (from) {
    _tlPushUndoOp({ tierlistId: tl.id, type: 'moveImage', imgId, fromZone: from.zone, fromIndex: from.index });
  }

  // Retirer de partout
  tl.unplaced = tl.unplaced.filter(id => id !== imgId);
  tl.tiers.forEach(t => { t.items = t.items.filter(id => id !== imgId); });

  if (targetZoneId === '__unplaced__') {
    // Tri actif (préférence de l'utilisateur, cf. tlUnplacedSortBtn) : la position de dépôt n'a pas
    // de sens, l'élément reprend sa place triée à l'affichage — on l'ajoute simplement en fin.
    if (_tlUnplacedSortMode(tl) !== 'manual') {
      tl.unplaced.push(imgId);
    } else {
      const beforeId = tlDropInsertBeforeId(tlUnplacedZone, e.clientX, e.clientY, imgId);
      let insertIdx = beforeId ? tl.unplaced.indexOf(beforeId) : tl.unplaced.length;
      if (insertIdx === -1) insertIdx = tl.unplaced.length;
      tl.unplaced.splice(insertIdx, 0, imgId);
    }
  } else {
    const tier = tl.tiers.find(t => t.id === targetZoneId);
    if (tier) {
      // Même fonction de calcul que l'aperçu (tlDragOver) — garantit que le résultat final
      // corresponde toujours exactement à la position montrée par le placeholder.
      const imgsDiv = e.currentTarget;
      const { idx: dropIdx, cards: dropCards } = _tlComputeDropIndex(imgsDiv, imgId, e.clientX, e.clientY);
      const insertIdx = _tlTierInsertIdx(tier, dropIdx, dropCards);
      if (window.__TL_DND_DEBUG) {
        const preview = window.__TL_DND_LAST_PREVIEW || {};
        const match = preview.idx === insertIdx;
        console.log(
          `[DND] ${match ? 'OK — pareil' : '⚠️ DIFFÉRENT'} — aperçu annonçait la position ${preview.idx}, drop réel a mis à la position ${insertIdx}` +
          ` (dernier survol à x=${preview.x},y=${preview.y} / drop à x=${Math.round(e.clientX)},y=${Math.round(e.clientY)})`
        );
      }
      tier.items.splice(insertIdx, 0, imgId);
    }
  }

  tlTouchFolderChain(_tlEffectiveFolderId(tl));
  // Groupe SEUL, jamais l'index (même règle que cocher une case Bingo) : un déplacement ne change
  // aucun champ de l'index hormis updatedAt du dossier, laissé en mémoire et transmis à la prochaine
  // action qui écrit l'index — sinon chaque déplacement renvoyait tout l'index à tous les
  // utilisateurs, avec un rendu complet de leur Tier List en prime.
  tlSaveGroup(_rootForDrop.id);
  // Déplacer une image entre tiers/non-placés ne change jamais la hauteur du control-panel
  // au-dessus de .tl-layout : on peut sauter le reflow.
  // Ne reconstruire QUE les deux zones concernées au lieu de tous les tiers + toute la liste
  // non-placée + toutes leurs images. Sur une grosse tierlist (beaucoup d'images), c'est la
  // partie la plus coûteuse de tlRender().
  // Au mieux : une seule carte déplacée (_tlMoveImageCard) ; sinon les deux zones reconstruites.
  // Diaporama : élément affiché glissé depuis la droite = comme un bouton d'envoi (élément suivant) ;
  // sinon pastille du nom et contour des boutons d'envoi remis à jour.
  const fromSlideshowStage = _tlSlideshowDragFromStage && _tlSlideshowTlId === tl.id;
  if (_tlSlideshowDragFromStage) {
    // L'élément glissé va être remplacé par le suivant : son dragend n'arrivera pas, on nettoie ici.
    _tlSlideshowDragFromStage = false;
    tlDragImgId = null;
    _tlClearDragSourceHidden();
  }
  // Diaporama : élément arrivé dans un tier = rendu entièrement visible (cf _tlSlideshowMarkCard) ;
  // depuis l'élément affiché, posé juste avant de passer au suivant (pas consommé par un rendu
  // intermédiaire où il est encore l'élément affiché).
  const revealInTier = _tlSlideshowTlId === tl.id && targetZoneId !== '__unplaced__';
  const goNext = () => { if (revealInTier) _tlSlideshowRevealId = imgId; _tlSlideshowGo(1); };
  if (revealInTier && !fromSlideshowStage) _tlSlideshowRevealId = imgId;
  // Hors Diaporama : élément déposé dans un tier rendu entièrement visible (cf _tlRevealPlacedCard).
  const revealClassic = _tlSlideshowTlId !== tl.id && targetZoneId !== '__unplaced__';
  if (from && (_tlMoveImageCard(tl, imgId, from.zone, targetZoneId) || _tlPatchImageMove(tl, from.zone, targetZoneId))) {
    if (fromSlideshowStage) goNext();
    else if (_tlSlideshowTlId === tl.id) _tlRenderSlideshow(tl);
    if (revealClassic) _tlRevealPlacedInTiers(imgId);
    return;
  }
  tlRender(true);
  if (fromSlideshowStage) goNext();
  if (revealClassic) _tlRevealPlacedInTiers(imgId);
}

// Déplacement d'UNE image (glisser-déposer, diaporama) : retire sa carte de la zone de départ et
// insère une seule carte neuve à sa place dans la zone d'arrivée (taille/étiquettes propres à cette
// zone), sans toucher aux autres cartes. Vérifie ensuite que les cartes affichées des deux zones sont
// exactement, dans l'ordre, celles qu'aurait produites leur reconstruction ; au moindre écart, ou
// dans un cas non couvert (zone vide avec son message, template…), retourne false et l'appelant
// retombe sur _tlPatchImageMove, qui reconstruit les deux zones et répare donc le DOM.
function _tlMoveImageCard(tl, imgId, fromZoneId, toZoneId) {
  if (tl.isTemplate) return false;
  const zoneInfo = zoneId => {
    if (zoneId === '__unplaced__') return { el: tlUnplacedZone, ids: _tlUnplacedVisibleIds(tl), unplaced: true };
    const tier = tl.tiers.find(t => t.id === zoneId);
    const el = tier ? tlTiersZone.querySelector(`.tl-tier-images[data-dropzone="${zoneId}"]`) : null;
    return el ? { el, ids: tier.items, unplaced: false } : null;
  };
  const from = zoneInfo(fromZoneId);
  const to = toZoneId === fromZoneId ? from : zoneInfo(toZoneId);
  if (!from || !to) return false;
  const isCard = c => c.classList.contains('tl-img-card');
  // Message de zone vide ("Dépose des images ici", "Aucun résultat."…) : géré par la reconstruction.
  if ([...from.el.children].some(c => !isCard(c)) || [...to.el.children].some(c => !isCard(c))) return false;
  const known = new Set(_tlGetGroupImages(tl).map(i => i.id));
  const fromIds = from.ids.filter(id => known.has(id));
  const toIds = to === from ? fromIds : to.ids.filter(id => known.has(id));
  if (fromIds.length === 0 || toIds.length === 0) return false; // zone qui devient vide : message à afficher

  const cardsOf = el => [...el.children].filter(isCard);
  const oldCard = cardsOf(from.el).find(c => c.dataset.imgId === imgId);
  if (oldCard) oldCard.remove();
  let newCard = null;
  const pos = toIds.indexOf(imgId);
  if (pos !== -1) { // absent = masqué par la recherche dans "non placés"
    const img = tlFindImage(tl, imgId);
    if (!img) return false;
    const size = to.unplaced
      ? (_tlLocalUnplacedImgSize !== null ? _tlLocalUnplacedImgSize : _tlClampImgSize(tl.imgSize))
      : (_tlLocalImgSize !== null ? _tlLocalImgSize : _tlClampImgSize(tl.imgSize));
    newCard = tlBuildImgCard(tl, img, size, false, to.unplaced);
    const nextId = toIds[pos + 1];
    const nextCard = nextId ? cardsOf(to.el).find(c => c.dataset.imgId === nextId) : null;
    to.el.insertBefore(newCard, nextCard || null);
  }
  const matches = (el, ids) => {
    const cards = cardsOf(el);
    return cards.length === ids.length && cards.every((c, i) => c.dataset.imgId === ids[i]);
  };
  if (!matches(from.el, fromIds) || (to !== from && !matches(to.el, toIds))) return false;
  if (from.unplaced || to.unplaced) _tlUpdateUnplacedCount(tl);
  if (newCard && window.lucide) lucide.createIcons({ root: newCard });
  return true;
}

// Met à jour uniquement les zones DOM affectées par un déplacement d'image (source et
// destination), sans reconstruire tous les tiers ni toute la liste "non placées" — voir
// _tlFillTierImagesDiv/_tlFillUnplacedZone. Retourne false si le cas n'est pas géré (l'appelant
// doit alors retomber sur tlRender() complet).
function _tlPatchImageMove(tl, fromZoneId, toZoneId) {
  if (tl.isTemplate) return false; // structure/visibilité spécifique aux templates, non couverte ici

  const imgSize = _tlLocalImgSize !== null ? _tlLocalImgSize : _tlClampImgSize(tl.imgSize);
  const unplacedImgSize = _tlLocalUnplacedImgSize !== null ? _tlLocalUnplacedImgSize : _tlClampImgSize(tl.imgSize);

  const patchedZoneEls = [];
  const patchZone = (zoneId) => {
    if (zoneId === '__unplaced__') {
      _tlFillUnplacedZone(tl, unplacedImgSize);
      _tlUpdateUnplacedCount(tl);
      patchedZoneEls.push(tlUnplacedZone);
    } else {
      const tier = tl.tiers.find(t => t.id === zoneId);
      const imgsDiv = tlTiersZone.querySelector(`.tl-tier-images[data-dropzone="${zoneId}"]`);
      if (!tier || !imgsDiv) return false;
      _tlFillTierImagesDiv(tl, tier, imgsDiv, imgSize);
      patchedZoneEls.push(imgsDiv);
    }
    return true;
  };

  if (!patchZone(fromZoneId)) return false;
  if (toZoneId !== fromZoneId && !patchZone(toZoneId)) return false;
  // createIcons() sans scope re-scanne TOUTE la page (148+ icônes statiques + celles générées en JS)
  // à chaque déplacement d'image, alors que seules les 1-2 cartes réellement patchées ci-dessus
  // peuvent contenir une icône neuve (bouton zoom) — scope précis aux 1-2 zones patchées plutôt
  // qu'à tout tlEditor (source ET destination des tiers, jamais plus).
  if (window.lucide) patchedZoneEls.forEach(el => lucide.createIcons({ root: el }));
  return true;
}

// Exposer les fonctions de drag globalement (utilisées dans le HTML via attributs)
window.tlDragOver  = tlDragOver;
window.tlDragLeave = tlDragLeave;
window.tlDrop      = tlDrop;

// ── Renommer image ────────────────────────────────────────────────────────────
let tlRenameImgContext = null;

// Retrouve l'image par id dans l'état courant — ne jamais garder de référence directe à l'objet
// image d'un contexte async : un aller-retour Firebase (_dbTierlist.on('value')) reconstruit
// tl.images entre-temps et rend toute référence capturée obsolète.
function _tlFindImgById(tlId, imgId) {
  const tl = tlState.tierlists.find(t => t.id === tlId);
  if (!tl) return null;
  const images = _tlGetGroupImages(tl);
  return images.find(i => i.id === imgId) || null;
}

function tlOpenRenameImg(tl, img) {
  tlRenameImgContext = { tlId: tl.id, imgId: img.id, isNew: false };
  tlModalImgNameInput.value = img.name;
  tlModalImgName.classList.remove('hidden');
  setTimeout(() => { tlModalImgNameInput.focus(); tlModalImgNameInput.select(); }, 50);
}

// Ouvre la modal de nom pour une image tout juste collée (isNew: true → champ vide, placeholder =
// nom auto ; afterConfirm sert à enchaîner sur l'image collée suivante s'il y en a plusieurs).
function tlOpenNameNewImg(tl, img, afterConfirm) {
  tlRenameImgContext = { tlId: tl.id, imgId: img.id, isNew: true, afterConfirm };
  tlModalImgNameInput.value = '';
  tlModalImgNameInput.placeholder = img.name;
  tlModalImgName.classList.remove('hidden');
  setTimeout(() => { tlModalImgNameInput.focus(); }, 50);
}

function tlConfirmRenameImg() {
  if (!tlRenameImgContext) return;
  const { tlId, imgId, isNew, afterConfirm } = tlRenameImgContext;
  const img = _tlFindImgById(tlId, imgId);
  const newName = tlModalImgNameInput.value.trim();
  if (img) {
    if (isNew) {
      if (newName) img.name = newName;
    } else if (newName && newName !== img.name) {
      const tl = tlState.tierlists.find(t => t.id === tlId);
      _tlPushUndoOp({ tierlistId: tlId, groupRootId: _tlGroupRoot(tl).id, type: 'renameImage', imgId: img.id, oldName: img.name });
      img.name = newName;
      img.updatedAt = Date.now();
    }
  }
  tlModalImgName.classList.add('hidden');
  tlModalImgNameInput.placeholder = "Nom de l'image...";
  tlRenameImgContext = null;
  const _tlForSave = tlState.tierlists.find(t => t.id === tlId);
  tlSave(_tlForSave ? _tlGroupRoot(_tlForSave).id : undefined);
  tlRender();
  if (isNew && afterConfirm) afterConfirm();
}

// ── Export des images d'un template (téléchargement individuel de chaque image) ──
function tlExportImages() {
  const tl = tlActiveTierlist();
  if (!tl || !tl.isTemplate) return;
  const images = (tl.images || []).filter(img => (img.type || 'image') !== 'text' && img.src);
  if (images.length === 0) { uiAlert('Aucune image à exporter.', 'Export'); return; }
  const zip = new JSZip();
  const usedNames = new Set();
  images.forEach((img, i) => {
    let base = (img.name || `image_${i + 1}`).replace(/[^a-z0-9_-]/gi, '_') || `image_${i + 1}`;
    let name = base;
    let n = 2;
    while (usedNames.has(name)) { name = `${base}_${n++}`; }
    usedNames.add(name);
    const base64 = img.src.split(',')[1] || '';
    zip.file(name + '.jpg', base64, { base64: true });
  });
  zip.generateAsync({ type: 'blob' }).then(blob => {
    const link = document.createElement('a');
    link.download = (tl.name || 'images').replace(/[^a-z0-9]/gi, '_') + '.zip';
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}

// ── Modal nouvelle tierlist ───────────────────────────────────────────────────
let tlModalNewMode = 'create'; // 'create' | 'rename' | 'create-template'
let tlModalNewTargetId = null;
// "Nouveau Template" depuis l'accueil : fait apparaître la section génération dans ce même
// modal (fusion avec "Générer depuis ce template") — voir tlOpenNewTemplateModal / tlConfirmNewModal.
let _homeGenerateAfterTemplate = false;

function tlPopulateFolderSelect(selectEl, selectedId, excludeId) {
  const activeFolders = (tlState.folders || []).filter(f => !f.archived);
  selectEl.innerHTML = '<option value="">— Aucun dossier —</option>';
  // Exclure un dossier et ses descendants (pour éviter les cycles)
  const excluded = excludeId ? new Set([excludeId, ..._tlGetDescendantIds(excludeId)]) : new Set();
  function addOptions(parentId, depth) {
    activeFolders.filter(f => (f.parentId || null) === (parentId || null) && !excluded.has(f.id)).forEach(f => {
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = ' '.repeat(depth * 3) + '📁 ' + f.name;
      if (f.id === selectedId) opt.selected = true;
      selectEl.appendChild(opt);
      addOptions(f.id, depth + 1);
    });
  }
  addOptions(null, 0);
}

// Reconstruit une arborescence `.folders` imbriquée à partir de la liste plate tlState.folders
// (modèle `parentId`), pour réutiliser _setupFolderTreeDropdown (qui attend ce format, comme
// state.folders côté Bingo).
function _tlBuildFolderTree(excludeId) {
  const activeFolders = (tlState.folders || []).filter(f => !f.archived);
  const excluded = excludeId ? new Set([excludeId, ..._tlGetDescendantIds(excludeId)]) : new Set();
  function build(parentId) {
    return activeFolders.filter(f => (f.parentId || null) === parentId && !excluded.has(f.id))
      .map(f => ({ id: f.id, name: f.name, archived: f.archived, folders: build(f.id) }));
  }
  return build(null);
}

// ── Modal "Preset tiers" (presets + import inline + sauvegarde) ─────────────
let _tlTiersSourceTargetId = null;

// Dropdown custom des presets personnalisés (non protégés) uniquement — les presets protégés
// (Standard/Inversé) sont affichés à part, en boutons directs, cf. tlOpenTiersSourceModal.
function _tlSyncCustomPresetDropdown(customPresets, tl, id) {
  const wrap = document.getElementById('tl-tiers-source-preset-dropdown');
  const btn = document.getElementById('tl-tiers-source-preset-dropdown-btn');
  const list = document.getElementById('tl-tiers-source-preset-dropdown-list');
  const applyBtn = document.getElementById('tl-tiers-source-preset-apply-btn');
  const editBtn = document.getElementById('tl-tiers-source-preset-edit-btn');
  const delBtn = document.getElementById('tl-tiers-source-preset-delete-btn');

  const hasPresets = customPresets.length > 0;
  applyBtn.disabled = !hasPresets;
  editBtn.disabled = !hasPresets;
  delBtn.disabled = !hasPresets;

  if (!_tlCustomPresetDropdownValue || !customPresets.some(p => p.id === _tlCustomPresetDropdownValue)) {
    _tlCustomPresetDropdownValue = hasPresets ? customPresets[0].id : null;
  }

  const renderBtn = () => {
    btn.innerHTML = '';
    const preset = customPresets.find(p => p.id === _tlCustomPresetDropdownValue);
    if (!preset) { btn.textContent = '— Aucun preset —'; return; }
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tl-preset-row-name';
    nameSpan.textContent = preset.name;
    btn.appendChild(nameSpan);
    btn.appendChild(_tlBuildPresetDotsRow(preset));
  };

  list.innerHTML = '';
  customPresets.forEach(p => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'tl-preset-dropdown-item';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tl-preset-row-name';
    nameSpan.textContent = p.name;
    item.appendChild(nameSpan);
    item.appendChild(_tlBuildPresetDotsRow(p));
    item.addEventListener('click', () => {
      _tlCustomPresetDropdownValue = p.id;
      renderBtn();
      list.classList.add('hidden');
    });
    list.appendChild(item);
  });

  renderBtn();
  btn.onclick = () => list.classList.toggle('hidden');

  applyBtn.onclick = async () => {
    if (!_tlCustomPresetDropdownValue) return;
    if (await tlApplyPreset(tl, _tlCustomPresetDropdownValue) !== false) tlModalTiersSource.classList.add('hidden');
  };
  editBtn.onclick = () => {
    if (_tlCustomPresetDropdownValue) tlOpenPresetEditModal(_tlCustomPresetDropdownValue, id);
  };
  // Confirmation inline sous la ligne (jamais de modal empilé pour une suppression), même bloc que
  // Preset cases (cf. _buildElementPresetDeleteConfirm) ; retirée à chaque réouverture/rafraîchissement.
  const delRow = delBtn.parentElement;
  const removeDelConfirm = () => {
    if (delRow.nextElementSibling && delRow.nextElementSibling.classList.contains('element-preset-delete-confirm')) delRow.nextElementSibling.remove();
  };
  removeDelConfirm();
  delBtn.onclick = () => {
    const preset = customPresets.find(p => p.id === _tlCustomPresetDropdownValue);
    if (!preset) return;
    removeDelConfirm();
    const box = document.createElement('div');
    box.className = 'element-preset-delete-confirm';
    box.style.marginBottom = '8px';
    box.innerHTML = '<div></div><div class="element-preset-delete-confirm-actions">'
      + '<button class="btn-action btn-reset">Supprimer</button><button class="btn-action btn-secondary">Annuler</button></div>';
    box.firstChild.textContent = `Supprimer le preset "${preset.name}" ?`;
    const [yes, no] = box.querySelectorAll('button');
    yes.onclick = () => {
      tlDeletePreset(preset.id);
      _tlCustomPresetDropdownValue = null;
      tlOpenTiersSourceModal(id);
    };
    no.onclick = removeDelConfirm;
    delRow.after(box);
  };
}
let _tlCustomPresetDropdownValue = null;

// Sentinelle "pas de tierlist cible" (page Dossiers, bouton "Preset tiers" hors contexte) — truthy
// pour continuer à traverser les `if (id)`/`if (returnToId)` existants (rafraîchir après édition/
// suppression d'un preset), mais ne correspond à aucune tierlist réelle.
const TL_PRESETS_STANDALONE = '__standalone__';

function tlOpenTiersSourceModal(id) {
  const standalone = id === TL_PRESETS_STANDALONE;
  const tl = standalone ? null : tlState.tierlists.find(t => t.id === id);
  if (!standalone && !tl) return;
  _tlTiersSourceTargetId = id;

  document.getElementById('tl-modal-tiers-source').querySelector('.modal-box').classList.toggle('preset-standalone', standalone);

  const saveInput = document.getElementById('tl-tiers-source-save-input');
  const presets = tlState.tierPresets || [];
  const customPresets = presets.filter(p => !p.protected)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));

  if (!standalone) {
    const protectedList = document.getElementById('tl-tiers-source-protected-list');
    protectedList.innerHTML = '';
    const protectedPresets = presets.filter(p => p.protected);
    if (protectedPresets.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:0.8rem;color:var(--text-muted);';
      empty.textContent = 'Aucun preset standard.';
      protectedList.appendChild(empty);
    } else {
      protectedPresets.forEach(p => {
        const btn = document.createElement('button');
        btn.className = 'btn-action btn-secondary tl-preset-row-btn';
        btn.title = p.name + ' : ' + p.tiers.map(t => t.label).join(', ');
        const nameSpan = document.createElement('span');
        nameSpan.className = 'tl-preset-row-name';
        nameSpan.textContent = p.name;
        btn.appendChild(nameSpan);
        btn.appendChild(_tlBuildPresetDotsRow(p));
        btn.addEventListener('click', async () => {
          if (await tlApplyPreset(tl, p.id) !== false) tlModalTiersSource.classList.add('hidden');
        });
        protectedList.appendChild(btn);
      });
    }

    _tlPopulateImportTiersSelect(document.getElementById('tl-tiers-source-import-select'), id);
    document.getElementById('tl-tiers-source-import-confirm-btn').onclick = async () => {
      const sourceId = document.getElementById('tl-tiers-source-import-select').value;
      if (!sourceId) return;
      await tlImportTiersFrom(tl, sourceId);
      tlOpenTiersSourceModal(id);
    };

    saveInput.value = '';
    document.getElementById('tl-tiers-source-save-btn').onclick = () => {
      if (!saveInput.value.trim()) return;
      tlSaveCurrentAsPreset(tl, saveInput.value);
      tlOpenTiersSourceModal(id);
    };
  }

  _tlSyncCustomPresetDropdown(customPresets, tl, id);
  document.getElementById('tl-tiers-source-new-preset-btn').onclick = () => tlOpenPresetEditModal(null, id);

  if (window.lucide) lucide.createIcons({ root: document.getElementById('tl-modal-tiers-source') });
  tlModalTiersSource.classList.remove('hidden');
}

// ── Select "Importer depuis un autre dossier" — choix de la tier list source ─────────────
// Même pattern que le select de dossier parent (tlPopulateFolderSelect) : une liste plate
// indentée par profondeur de dossier, pas une arborescence interactive.
function _tlPopulateImportTiersSelect(selectEl, excludeId) {
  selectEl.innerHTML = '<option value="">— Choisir —</option>';
  const byFolder = (parentId, depth) => {
    (tlState.folders || []).filter(f => !f.archived && (f.parentId || null) === (parentId || null)).forEach(f => {
      const folderTierlists = tlState.tierlists.filter(t => !t.archived && t.folderId === f.id && !_tlHasLiveTemplate(t) && t.id !== excludeId);
      if (folderTierlists.length > 0) {
        const group = document.createElement('optgroup');
        group.label = ' '.repeat(depth * 3) + '📁 ' + f.name;
        folderTierlists.forEach(t => {
          const opt = document.createElement('option');
          opt.value = t.id;
          opt.textContent = (t.isTemplate ? '📋 ' : '') + t.name;
          group.appendChild(opt);
        });
        selectEl.appendChild(group);
      }
      byFolder(f.id, depth + 1);
    });
  };
  byFolder(null, 0);
  const toplevel = tlState.tierlists.filter(t => !t.archived && !t.folderId && !_tlHasLiveTemplate(t) && t.id !== excludeId);
  toplevel.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = (t.isTemplate ? '📋 ' : '') + t.name;
    selectEl.appendChild(opt);
  });
}

let _tlImportTiersOnPick = null; // callback(sourceId) — mode "création" (modal Nouveau tier, pas de tierlist encore créée)

// Mode "création" (modal Nouveau tier list) : pas de hub "Preset tiers" à ouvrir, juste un choix
// direct de tierlist source via le même select, réutilisé inline dans le modal de création
// (voir _tlSetupNewModalImportBtn) — reçoit l'id choisi via callback, appliqué après création.
function tlOpenImportTiersModal(targetId, onPick) {
  if (!onPick) return; // le mode "hub existant" est désormais géré inline dans tlOpenTiersSourceModal
  _tlImportTiersOnPick = onPick;
  const modal = document.getElementById('tl-modal-import-tiers-pick');
  const select = document.getElementById('tl-modal-import-tiers-pick-select');
  _tlPopulateImportTiersSelect(select, targetId || null);
  modal.classList.remove('hidden');
}

document.getElementById('tl-modal-import-tiers-pick-confirm').addEventListener('click', () => {
  const sourceId = document.getElementById('tl-modal-import-tiers-pick-select').value;
  if (!sourceId || !_tlImportTiersOnPick) return;
  _tlImportTiersOnPick(sourceId);
  _tlImportTiersOnPick = null;
  document.getElementById('tl-modal-import-tiers-pick').classList.add('hidden');
});
const _tlCloseImportTiersPickModal = () => {
  document.getElementById('tl-modal-import-tiers-pick').classList.add('hidden');
  _tlImportTiersOnPick = null;
};

// ── Modal édition d'un preset (nom + tiers) ──────────────────────────────────
let _tlPresetEditId = null; // null = nouveau preset
let _tlPresetEditTiers = []; // [{label, color}] — copie de travail
let _tlPresetEditReturnToId = null; // id de la tierlist qui a ouvert le hub, pour y revenir

function tlOpenPresetEditModal(presetId, returnToId) {
  _tlPresetEditId = presetId;
  _tlPresetEditReturnToId = returnToId;
  const preset = presetId ? (tlState.tierPresets || []).find(p => p.id === presetId) : null;
  document.getElementById('tl-modal-preset-edit-name').value = preset ? preset.name : '';
  _tlPresetEditTiers = preset ? preset.tiers.map(t => ({ ...t })) : [];
  _tlRenderPresetEditTiers();
  tlModalTiersSource.classList.add('hidden');
  document.getElementById('tl-modal-preset-edit').classList.remove('hidden');
}

// Ferme tout popover de couleur ouvert (appelé avant d'en ouvrir un autre, ou au clic ailleurs)
function _tlClosePresetColorPopover() {
  const existing = document.querySelector('.tl-preset-color-popover');
  if (existing) existing.remove();
}

function _tlOpenPresetColorPopover(dotEl, tier) {
  _tlClosePresetColorPopover();
  const popover = document.createElement('div');
  popover.className = 'tl-preset-color-popover';
  popover.addEventListener('click', e => e.stopPropagation());

  const swatchesRow = document.createElement('div');
  swatchesRow.className = 'tl-preset-color-popover-swatches';
  TL_PRESET_COLORS.forEach(color => {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'tl-swatch';
    sw.style.background = color;
    if (color === tier.color) sw.classList.add('selected');
    sw.addEventListener('click', () => {
      tier.color = color;
      _tlClosePresetColorPopover();
      _tlRenderPresetEditTiers();
      _tlCommitPresetEdit();
    });
    swatchesRow.appendChild(sw);
  });
  popover.appendChild(swatchesRow);

  const customInput = buildColorPicker(tier.color);
  customInput.addEventListener('input', () => {
    tier.color = customInput.value;
    dotEl.style.background = customInput.value;
  });
  // Enregistre à chaque relâchement sans fermer le popover (l'ancien input natif n'émettait 'change'
  // qu'à la fermeture de la fenêtre Windows) : on peut ajuster plusieurs fois, clic ailleurs pour fermer.
  customInput.addEventListener('change', () => _tlCommitPresetEdit());
  popover.appendChild(customInput);

  // position:fixed calculé en JS plutôt que absolute : la liste de tiers a overflow-y:auto et
  // couperait visuellement tout popover positionné relativement à elle.
  document.body.appendChild(popover);
  const dotRect = dotEl.getBoundingClientRect();
  popover.style.position = 'fixed';
  popover.style.left = dotRect.left + 'px';
  // Sous la pastille, ou au-dessus si le sélecteur déplié dépasse du bas de l'écran.
  const placePopover = () => {
    const below = dotRect.bottom + 6;
    popover.style.top = (below + popover.offsetHeight > window.innerHeight - 8 ? Math.max(8, dotRect.top - 6 - popover.offsetHeight) : below) + 'px';
  };
  placePopover();
  customInput.querySelector('.color-picker-toggle').addEventListener('click', placePopover);

  setTimeout(() => document.addEventListener('click', _tlClosePresetColorPopover, { once: true }), 0);
}

function _tlRenderPresetEditTiers() {
  const wrap = document.getElementById('tl-modal-preset-edit-tiers');
  wrap.innerHTML = '';
  _tlPresetEditTiers.forEach((tier, idx) => {
    const row = document.createElement('div');
    row.className = 'modal-item-row tl-preset-edit-row';
    row.draggable = true;
    row.dataset.idx = idx;

    const dragHandle = document.createElement('span');
    dragHandle.className = 'tl-folder-drag-handle';
    dragHandle.innerHTML = '<i data-lucide="grip"></i>';
    row.appendChild(dragHandle);

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'tl-preset-dot tl-preset-dot-btn';
    dot.style.background = tier.color;
    dot.style.position = 'relative';
    dot.title = 'Changer la couleur';
    dot.addEventListener('click', e => {
      e.stopPropagation();
      _tlOpenPresetColorPopover(dot, tier);
    });
    row.appendChild(dot);

    const label = document.createElement('span');
    label.className = 'tl-preset-row-name';
    label.style.flex = '1';
    label.style.cursor = 'text';
    label.textContent = tier.label;
    label.title = 'Cliquer pour renommer';
    label.addEventListener('click', ev => {
      // Curseur exactement au caractère cliqué (mesuré avant le remplacement), sinon à la fin.
      const caret = _tlCaretOffsetFromClick(label, ev.clientX, ev.clientY);
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'modal-text-input';
      input.value = tier.label;
      input.style.flex = '1';
      label.replaceWith(input);
      input.focus();
      const position = caret !== null ? caret : input.value.length;
      input.setSelectionRange(position, position);
      const commit = () => {
        const val = input.value.trim();
        if (val) tier.label = val;
        _tlRenderPresetEditTiers();
        _tlCommitPresetEdit();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        if (e.key === 'Escape') { input.removeEventListener('blur', commit); _tlRenderPresetEditTiers(); }
      });
    });
    row.appendChild(label);

    const del = document.createElement('button');
    del.className = 'btn-action btn-secondary';
    del.title = 'Supprimer ce tier';
    del.innerHTML = '<i data-lucide="x"></i>';
    del.addEventListener('click', () => {
      _tlPresetEditTiers.splice(idx, 1);
      _tlRenderPresetEditTiers();
      _tlCommitPresetEdit();
    });
    row.appendChild(del);

    // Réordonnement par drag & drop, directement dans la copie de travail _tlPresetEditTiers
    row.addEventListener('dragstart', e => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(idx));
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', e => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      const fromIdx = parseInt(e.dataTransfer.getData('text/plain'));
      const toIdx = idx;
      if (fromIdx === toIdx || isNaN(fromIdx)) return;
      const [moved] = _tlPresetEditTiers.splice(fromIdx, 1);
      _tlPresetEditTiers.splice(toIdx, 0, moved);
      _tlRenderPresetEditTiers();
      _tlCommitPresetEdit();
    });

    wrap.appendChild(row);
  });
  if (window.lucide) lucide.createIcons({ root: wrap });
}

// Sauvegarde automatique : appelée après chaque modification (ajout/suppression/réordonnancement/
// couleur/renommage d'un tier ou du preset) — pas de bouton "Enregistrer" à part. Tant qu'aucun nom
// n'est saisi ou qu'il n'y a aucun tier, rien n'est persisté ; dès que les deux existent, crée le
// preset au premier appel puis le met à jour ensuite (_tlPresetEditId bascule de null vers l'id créé).
function _tlCommitPresetEdit() {
  const name = document.getElementById('tl-modal-preset-edit-name').value.trim();
  if (!name || _tlPresetEditTiers.length === 0) return;
  if (!Array.isArray(tlState.tierPresets)) tlState.tierPresets = [];
  if (_tlPresetEditId) {
    const preset = tlState.tierPresets.find(p => p.id === _tlPresetEditId);
    if (preset && !preset.protected) { preset.name = name; preset.tiers = _tlPresetEditTiers.map(t => ({ ...t })); }
  } else {
    const created = { id: uid(), name, tiers: _tlPresetEditTiers.map(t => ({ ...t })) };
    tlState.tierPresets.push(created);
    _tlPresetEditId = created.id;
  }
  tlSave(); // presets : global, index-only
}

document.getElementById('tl-modal-preset-edit-add-tier').addEventListener('click', () => {
  _tlPresetEditTiers.push({ label: '?', color: TL_PRESET_COLORS[0] });
  _tlRenderPresetEditTiers();
  _tlCommitPresetEdit();
});

document.getElementById('tl-modal-preset-edit-name').addEventListener('input', _tlCommitPresetEdit);

const _tlClosePresetEditModal = () => {
  document.getElementById('tl-modal-preset-edit').classList.add('hidden');
  if (_tlPresetEditReturnToId) tlOpenTiersSourceModal(_tlPresetEditReturnToId);
};

function tlPopulatePresetSelect(selectEl) {
  selectEl.innerHTML = '';
  tlGetAllPresets().forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    selectEl.appendChild(opt);
  });
  // Le <select> natif reste cette source de vérité (lu via .value ailleurs), mais un dropdown
  // custom par-dessus affiche le nom + les pastilles de couleur du preset — impossible avec un
  // <select> natif seul.
  _tlSyncPresetDropdown(selectEl);
}

function _tlBuildPresetDotsRow(preset) {
  const row = document.createElement('span');
  row.className = 'tl-preset-row-dots';
  preset.tiers.forEach(t => {
    const dot = document.createElement('span');
    dot.className = 'tl-preset-dot';
    dot.style.background = t.color;
    row.appendChild(dot);
  });
  return row;
}

function _tlSyncPresetDropdown(selectEl) {
  const wrap = selectEl.parentElement.querySelector('.tl-preset-dropdown');
  if (!wrap) return;
  const btn = wrap.querySelector('.tl-preset-dropdown-btn');
  const list = wrap.querySelector('.tl-preset-dropdown-list');
  const presets = tlGetAllPresets();

  const renderBtn = () => {
    btn.innerHTML = '';
    const preset = presets.find(p => p.id === selectEl.value) || presets[0];
    if (!preset) { btn.textContent = '— Aucun preset —'; return; }
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tl-preset-row-name';
    nameSpan.textContent = preset.name;
    btn.appendChild(nameSpan);
    btn.appendChild(_tlBuildPresetDotsRow(preset));
  };

  list.innerHTML = '';
  presets.forEach(p => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'tl-preset-dropdown-item';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'tl-preset-row-name';
    nameSpan.textContent = p.name;
    item.appendChild(nameSpan);
    item.appendChild(_tlBuildPresetDotsRow(p));
    item.addEventListener('click', () => {
      selectEl.value = p.id;
      renderBtn();
      list.classList.add('hidden');
    });
    list.appendChild(item);
  });

  if (presets.length > 0 && !presets.some(p => p.id === selectEl.value)) selectEl.value = presets[0].id;
  renderBtn();

  btn.onclick = () => list.classList.toggle('hidden');
}
document.addEventListener('click', e => {
  document.querySelectorAll('.tl-preset-dropdown-list:not(.hidden)').forEach(list => {
    if (!list.parentElement.contains(e.target)) list.classList.add('hidden');
  });
});

// Preset/import choisis dans le modal de création — id d'un preset OU id d'une tierlist source à
// importer (mutuellement exclusifs : importer écrase le choix de preset et inversement).
let _tlNewModalImportSourceId = null;

function _tlSetupNewModalImportBtn() {
  const btn = document.getElementById('tl-modal-new-import-tiers-btn');
  if (!btn) return;
  btn.textContent = _tlNewModalImportSourceId
    ? 'Importer tiers : ' + (tlState.tierlists.find(t => t.id === _tlNewModalImportSourceId)?.name || '?')
    : 'Importer tiers';
  btn.onclick = () => {
    tlOpenImportTiersModal(null, sourceId => {
      _tlNewModalImportSourceId = sourceId;
      _tlSetupNewModalImportBtn();
    });
  };
}

function tlOpenNewTemplateModal(presetFolderId, fromHome = false) {
  tlModalNewMode = 'create-template';
  tlModalNewTargetId = null;
  _tlNewModalImportSourceId = null;
  _homeGenerateAfterTemplate = fromHome;
  tlModalNewTitle.textContent = 'Nouveau template';
  tlModalNewInput.value = '';
  tlModalNewInput.placeholder = 'Nom du template...';
  const wrap = document.getElementById('tl-modal-new-folder-wrap');
  if (wrap) {
    wrap.style.display = '';
    tlPopulateFolderSelect(tlModalNewFolderSelect, presetFolderId || '');
    const dropdownBtn = document.getElementById('tl-modal-new-folder-dropdown-btn');
    if (dropdownBtn) _setupFolderTreeDropdown(tlModalNewFolderSelect, dropdownBtn, _tlBuildFolderTree(), '— Aucun dossier —', 'fp_tlnewmodal_collapsed', null, true);
  }
  const presetWrap = document.getElementById('tl-modal-new-preset-wrap');
  if (presetWrap) {
    presetWrap.style.display = '';
    tlPopulatePresetSelect(document.getElementById('tl-modal-new-preset-select'));
    _tlSetupNewModalImportBtn();
  }
  // Section génération (fusion avec le modal "Générer depuis ce template") : visible uniquement
  // pour "Nouveau Template" depuis l'accueil (_homeGenerateAfterTemplate).
  const generateWrap = document.getElementById('tl-modal-new-generate-wrap');
  if (generateWrap) {
    generateWrap.classList.toggle('hidden', !fromHome);
    if (fromHome) {
      const nameInput = document.getElementById('tl-modal-new-generate-name-input');
      if (nameInput) nameInput.value = '';
      generateWrap.querySelectorAll('.grid-name-preset-check input').forEach(cb => { cb.checked = false; });
    }
  }
  tlModalNew.classList.remove('hidden');
  setTimeout(() => { tlModalNewInput.focus(); }, 50);
}

function tlOpenRenameModal(id) {
  const tl = tlState.tierlists.find(t => t.id === id);
  if (!tl) return;
  tlModalNewMode = 'rename';
  tlModalNewTargetId = id;
  tlModalNewTitle.textContent = 'Renommer la liste';
  tlModalNewInput.value = tl.name;
  tlModalNewInput.placeholder = 'Nom de la liste...';
  // Cacher le select dossier et le select preset en mode rename
  const wrap = document.getElementById('tl-modal-new-folder-wrap');
  if (wrap) wrap.style.display = 'none';
  const presetWrap = document.getElementById('tl-modal-new-preset-wrap');
  if (presetWrap) presetWrap.style.display = 'none';
  tlModalNew.classList.remove('hidden');
  setTimeout(() => { tlModalNewInput.focus(); tlModalNewInput.select(); }, 50);
}

async function tlConfirmNewModal() {
  const val = tlModalNewInput.value.trim();
  if (!val) return;
  // "Nouveau Template" depuis l'accueil : lire la section génération fusionnée AVANT de fermer
  // le modal (mêmes champs que l'ex-modal "Générer depuis ce template").
  const generateAfter = tlModalNewMode === 'create-template' && _homeGenerateAfterTemplate;
  let generateNames = [];
  if (generateAfter) {
    const checked = [...document.querySelectorAll('#tl-modal-new-generate-wrap .grid-name-preset-check input:checked')].map(cb => cb.value);
    const nameInput = document.getElementById('tl-modal-new-generate-name-input');
    generateNames = checked.length > 0 ? checked : [(nameInput?.value.trim()) || 'Liste 1'];
  }
  tlModalNew.classList.add('hidden');
  if (tlModalNewMode === 'create' || tlModalNewMode === 'create-template') {
    const folderId = tlModalNewFolderSelect ? tlModalNewFolderSelect.value || null : null;
    const isTemplate = tlModalNewMode === 'create-template';
    let created;
    if (_tlNewModalImportSourceId) {
      // "Importer tiers" prime sur le choix de preset : créer sans preset, puis remplacer les
      // tiers par ceux de la tierlist source choisie (même comportement que dans le hub
      // "Gérer les tiers" — tlImportTiersFrom / _tlReplaceTiers).
      created = tlCreate(val, folderId, isTemplate, null);
      // Re-résoudre depuis tlState : tlSave() dans tlCreate() peut avoir déclenché une
      // resynchronisation qui remplace les objets tierlists par de nouvelles instances.
      const createdFresh = tlState.tierlists.find(t => t.id === created.id) || created;
      // Le chargement de la source (non préchargée) est géré en interne par tlImportTiersFrom — la
      // cible n'a rien à précharger (elle vient d'être créée, propre root fraîche).
      await tlImportTiersFrom(createdFresh, _tlNewModalImportSourceId);
    } else {
      const presetSelect = document.getElementById('tl-modal-new-preset-select');
      created = tlCreate(val, folderId, isTemplate, presetSelect ? presetSelect.value || null : null);
    }
    _tlNewModalImportSourceId = null;
    if (generateAfter && created) {
      _homeGenerateAfterTemplate = false;
      let lastGenerated = null;
      generateNames.forEach(gname => { lastGenerated = _tlCreateFromTemplate(created.id, gname); });
      tlSave(created.id);
      // Rejoindre directement la liste générée (comme "Rejoindre Template").
      if (lastGenerated) {
        _tlLocalActiveTierlistId = lastGenerated.id;
        _tlLocalNoSelection = false;
        saveUserPrefs({ tlActiveTierlistId: lastGenerated.id, tlNoSelection: false });
      }
      window._switchPage('tierlist');
      tlRender();
    }
  } else if (tlModalNewMode === 'rename') {
    tlRename(tlModalNewTargetId, val);
  }
}

// ── Modal nouveau/modifier tier ───────────────────────────────────────────────
const tlModalTierTitle = document.getElementById('tl-modal-tier-title');
const tlColorSwatches  = document.getElementById('tl-color-swatches');

let tlTierModalCtx = null; // { mode: 'create' } | { mode: 'edit', tl, tier }
let tlTierSelectedColor = TL_PRESET_COLORS[0];

function tlInitSwatches() {
  tlColorSwatches.innerHTML = '';
  TL_PRESET_COLORS.forEach(color => {
    const sw = document.createElement('button');
    sw.className = 'tl-swatch';
    sw.type = 'button';
    sw.style.background = color;
    sw.dataset.color = color;
    sw.title = color;
    sw.addEventListener('click', () => tlSelectColor(color, sw));
    tlColorSwatches.appendChild(sw);
  });
}

function tlSelectColor(color, swatchEl) {
  tlTierSelectedColor = color;
  tlModalTierColor.value = color;
  tlColorSwatches.querySelectorAll('.tl-swatch').forEach(s => s.classList.remove('selected'));
  if (swatchEl) swatchEl.classList.add('selected');
  else tlColorSwatches.querySelectorAll('.tl-swatch').forEach(s => {
    if (s.dataset.color === color) s.classList.add('selected');
  });
}

function tlOpenTierModal(ctx = { mode: 'create' }) {
  tlTierModalCtx = ctx;
  if (ctx.mode === 'color') {
    tlModalTierTitle.textContent = 'Modifier la couleur';
    tlModalTierLabel.style.display = 'none';
    document.getElementById('tl-modal-tier-confirm').textContent = 'Enregistrer';
    tlSelectColor(ctx.tier.color, null);
    tlModalTierColor.value = ctx.tier.color;
  } else if (ctx.mode === 'edit') {
    tlModalTierTitle.textContent = 'Modifier le tier';
    tlModalTierLabel.style.display = '';
    tlModalTierLabel.value = ctx.tier.label;
    document.getElementById('tl-modal-tier-confirm').textContent = 'Enregistrer';
    tlSelectColor(ctx.tier.color, null);
    tlModalTierColor.value = ctx.tier.color;
  } else {
    tlModalTierTitle.textContent = 'Nouveau tier';
    tlModalTierLabel.style.display = '';
    tlModalTierLabel.value = '';
    document.getElementById('tl-modal-tier-confirm').textContent = 'Ajouter';
    tlSelectColor(TL_PRESET_COLORS[0], null);
    tlModalTierColor.value = TL_PRESET_COLORS[0];
  }
  tlModalTierColor.close();
  tlModalTier.classList.remove('hidden');
  if (ctx.mode !== 'color') setTimeout(() => { tlModalTierLabel.focus(); tlModalTierLabel.select(); }, 50);
}

function tlConfirmTierModal() {
  const color = tlTierSelectedColor;
  tlModalTier.classList.add('hidden');
  if (tlTierModalCtx && tlTierModalCtx.mode === 'color') {
    const { tl, tier } = tlTierModalCtx;
    _tlPushUndoOp({ tierlistId: tl.id, type: 'editTier', tierId: tier.id, oldLabel: tier.label, oldColor: tier.color });
    tier.color = color;
    tlSave(_tlGroupRoot(tl).id);
    tlRender();
    tlTierModalCtx = null;
    return;
  }
  const label = tlModalTierLabel.value.trim();
  if (!label) return;
  if (tlTierModalCtx && tlTierModalCtx.mode === 'edit') {
    const { tl, tier } = tlTierModalCtx;
    _tlPushUndoOp({ tierlistId: tl.id, type: 'editTier', tierId: tier.id, oldLabel: tier.label, oldColor: tier.color });
    tier.label = label;
    tier.color = color;
    tlSave(_tlGroupRoot(tl).id);
    tlRender();
  } else {
    tlAddTier(label, color);
  }
  tlTierModalCtx = null;
}

// ── Gestion dossier — remplacée par menus contextuels dynamiques ──────────────

function tlOpenFolderManageModal(id, anchorEl) {
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (!folder) return;
  const { addItem } = _tlMakeCtxMenu(anchorEl, null);
  addItem('pencil', 'Renommer', false, () => tlOpenFolderModal('edit', id));
  addItem('move', 'Déplacer', false, () => tlOpenMoveFolderModal(id));
  addItem(folder.softArchived ? 'archive-restore' : 'archive', folder.softArchived ? 'Désarchiver' : 'Archiver', false, () => tlToggleArchiveFolder(id));
  addItem('trash-2', 'Supprimer', true, () => confirmDelete(`le dossier "${folder.name}" et les templates/listes qu'il contient`, () => tlDeleteFolder(id)));
}

// ── Modal nouveau/renommer dossier ────────────────────────────────────────────
let _tlFolderModalMode = 'create'; // 'create' | 'rename'
let _tlFolderModalTargetId = null;
const tlModalFolder       = document.getElementById('tl-modal-folder');
const tlModalFolderTitle  = document.getElementById('tl-modal-folder-title');
const tlModalFolderInput  = document.getElementById('tl-modal-folder-input');
const tlModalFolderConfirm = document.getElementById('tl-modal-folder-confirm');

const tlModalFolderParentSelect = document.getElementById('tl-modal-folder-parent-select');
const tlModalFolderParentWrap   = document.getElementById('tl-modal-folder-parent-wrap');

function tlOpenFolderModal(mode = 'create', id = null, currentName = '', presetParentId = null) {
  _tlFolderModalMode = mode;
  _tlFolderModalTargetId = id;
  const numberingCheckWrap = document.getElementById('tl-modal-folder-numbering-check-wrap');
  const numberingWrap = document.getElementById('tl-modal-folder-numbering-wrap');
  const seasonCb = document.getElementById('tl-modal-folder-numbering-season');
  const episodeCb = document.getElementById('tl-modal-folder-numbering-episode');
  const numberingNumber = document.getElementById('tl-modal-folder-numbering-number');
  const prefixEl = document.getElementById('tl-modal-folder-name-prefix');
  if (mode === 'rename') {
    tlModalFolderTitle.textContent = 'Renommer le dossier';
    tlModalFolderConfirm.textContent = 'Renommer';
    tlModalFolderInput.value = currentName;
    tlModalFolderInput.placeholder = 'Nom...';
    if (tlModalFolderParentWrap) tlModalFolderParentWrap.style.display = 'none';
    if (numberingCheckWrap) numberingCheckWrap.style.display = 'none';
    if (numberingWrap) numberingWrap.classList.add('hidden');
  } else if (mode === 'edit') {
    const folder = (tlState.folders || []).find(f => f.id === id);
    if (!folder) return;
    tlModalFolderTitle.textContent = 'Renommer le dossier';
    tlModalFolderConfirm.textContent = 'Renommer';
    tlModalFolderInput.placeholder = 'Nom (optionnel)...';
    if (tlModalFolderParentWrap) tlModalFolderParentWrap.style.display = 'none';
    if (numberingCheckWrap) numberingCheckWrap.style.display = '';
    if (folder.numbering) {
      if (seasonCb) seasonCb.checked = folder.numbering.type === 'season';
      if (episodeCb) episodeCb.checked = folder.numbering.type === 'episode';
      if (numberingWrap) numberingWrap.classList.remove('hidden');
      if (numberingNumber) numberingNumber.value = folder.numbering.number;
      tlModalFolderInput.value = folder.numbering.subtitle || '';
    } else {
      if (seasonCb) seasonCb.checked = false;
      if (episodeCb) episodeCb.checked = false;
      if (numberingWrap) numberingWrap.classList.add('hidden');
      if (numberingNumber) numberingNumber.value = '';
      tlModalFolderInput.value = folder.name;
    }
  } else if (mode === 'duplicate') {
    const folder = (tlState.folders || []).find(f => f.id === id);
    if (!folder) return;
    tlModalFolderTitle.textContent = 'Dupliquer le dossier';
    tlModalFolderConfirm.textContent = 'Dupliquer';
    tlModalFolderInput.placeholder = 'Nom (optionnel)...';
    if (tlModalFolderParentWrap) tlModalFolderParentWrap.style.display = 'none';
    if (numberingCheckWrap) numberingCheckWrap.style.display = '';
    if (folder.numbering) {
      const siblings = (tlState.folders || []).filter(f => !f.archived && (f.parentId || null) === (folder.parentId || null));
      if (seasonCb) seasonCb.checked = folder.numbering.type === 'season';
      if (episodeCb) episodeCb.checked = folder.numbering.type === 'episode';
      if (numberingWrap) numberingWrap.classList.remove('hidden');
      if (numberingNumber) numberingNumber.value = _nextFolderNumber(siblings, folder.numbering.type);
      tlModalFolderInput.value = folder.numbering.subtitle || '';
    } else {
      if (seasonCb) seasonCb.checked = false;
      if (episodeCb) episodeCb.checked = false;
      if (numberingWrap) numberingWrap.classList.add('hidden');
      if (numberingNumber) numberingNumber.value = '';
      tlModalFolderInput.value = '';
    }
  } else {
    tlModalFolderTitle.textContent = 'Nouveau dossier';
    tlModalFolderConfirm.textContent = 'Créer';
    tlModalFolderInput.value = '';
    tlModalFolderInput.placeholder = 'Nom (optionnel)...';
    if (tlModalFolderParentWrap) {
      tlModalFolderParentWrap.style.display = '';
      tlPopulateFolderSelect(tlModalFolderParentSelect, presetParentId || '');
      tlModalFolderParentSelect.options[0].textContent = '— Aucun (racine) —';
      const parentDropdownBtn = document.getElementById('tl-modal-folder-parent-dropdown-btn');
      if (parentDropdownBtn) _setupFolderTreeDropdown(tlModalFolderParentSelect, parentDropdownBtn, _tlBuildFolderTree(), '— Aucun (racine) —', 'fp_tlfoldermodal_collapsed', null, true);
    }
    if (numberingCheckWrap) numberingCheckWrap.style.display = '';
    if (seasonCb) seasonCb.checked = false;
    if (episodeCb) episodeCb.checked = false;
    if (numberingWrap) numberingWrap.classList.add('hidden');
    if (numberingNumber) numberingNumber.value = '';
  }
  // Texte avant le numéro : celui du dossier édité/dupliqué, sinon "S" (devient "Ep" si Épisode est coché).
  const numberingLabel = document.getElementById('tl-modal-folder-numbering-label');
  if (numberingLabel) {
    const srcFolder = (mode === 'edit' || mode === 'duplicate') ? (tlState.folders || []).find(f => f.id === id) : null;
    const n = srcFolder && srcFolder.numbering;
    numberingLabel.value = n ? (typeof n.label === 'string' ? n.label : _defaultNumberingLabel(n.type)) : _defaultNumberingLabel('season');
  }
  _updateNamePrefixPreview(seasonCb, episodeCb, numberingNumber, tlModalFolderInput, prefixEl, numberingLabel);
  tlModalFolder.classList.remove('hidden');
  setTimeout(() => { tlModalFolderInput.focus(); if (mode !== 'create') tlModalFolderInput.select(); }, 50);
}

function tlConfirmFolderModal() {
  if (_tlFolderModalMode === 'create' || _tlFolderModalMode === 'edit' || _tlFolderModalMode === 'duplicate') {
    const seasonCb = document.getElementById('tl-modal-folder-numbering-season');
    const episodeCb = document.getElementById('tl-modal-folder-numbering-episode');
    const numberingNumber = document.getElementById('tl-modal-folder-numbering-number');
    const type = _readNumberingType(seasonCb, episodeCb);
    const subtitle = tlModalFolderInput.value.trim();
    let numbering = null;
    let name;
    if (type) {
      const num = parseInt(numberingNumber.value, 10);
      if (!num || num < 1) { numberingNumber.focus(); return; }
      // Texte avant le numéro gardé tel quel (pas de trim) : un espace final est voulu.
      const numberingLabel = document.getElementById('tl-modal-folder-numbering-label');
      numbering = { type, number: num, subtitle, label: numberingLabel ? numberingLabel.value : _defaultNumberingLabel(type) };
      name = formatNumberedFolderName(numbering);
    } else {
      if (_tlFolderModalMode !== 'duplicate' && !subtitle) { tlModalFolderInput.focus(); return; }
      name = subtitle;
    }
    tlModalFolder.classList.add('hidden');
    if (_tlFolderModalMode === 'edit') {
      const folder = (tlState.folders || []).find(f => f.id === _tlFolderModalTargetId);
      if (folder) {
        folder.name = name;
        folder.numbering = numbering;
        tlTouchFolderChain(folder.id);
        tlSave(); // dossier seul : index-only
        tlRender();
      }
      return;
    }
    if (_tlFolderModalMode === 'duplicate') {
      tlDuplicateFolder(_tlFolderModalTargetId, undefined, numbering);
      return;
    }
    const parentId = tlModalFolderParentSelect ? tlModalFolderParentSelect.value || null : null;
    tlCreateFolder(name, parentId, numbering);
  } else if (_tlFolderModalMode === 'rename' && _tlFolderModalTargetId) {
    const val = tlModalFolderInput.value.trim();
    if (!val) return;
    tlModalFolder.classList.add('hidden');
    tlRenameFolder(_tlFolderModalTargetId, val);
  }
}

_wireNumberingChecks(
  document.getElementById('tl-modal-folder-numbering-season'),
  document.getElementById('tl-modal-folder-numbering-episode'),
  document.getElementById('tl-modal-folder-numbering-wrap'),
  document.getElementById('tl-modal-folder-numbering-number'),
  tlModalFolderInput,
  document.getElementById('tl-modal-folder-name-prefix'),
  document.getElementById('tl-modal-folder-numbering-label')
);

tlModalFolderConfirm.addEventListener('click', tlConfirmFolderModal);
tlModalFolderInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') tlConfirmFolderModal();
  if (e.key === 'Escape') tlModalFolder.classList.add('hidden');
});

// Bouton + Dossier
// Page Dossiers : emplacement prérempli = chemin affiché dans la colonne Dossiers Tier List.
document.getElementById('tl-btn-new-folder').addEventListener('click', () => tlOpenFolderModal('create', null, '', _tlFoldersNavFolderId || null));

// (tl-ctx-overlay supprimé — remplacé par menus contextuels dynamiques)

// ── Modal "Gérer les tiers" — listeners de fermeture ─────────────────────────
const tlModalTiersSource = document.getElementById('tl-modal-tiers-source');

// ── Comparaison : menu déroulant "Listes" ouvert au CLIC (cocher/décocher, tout coché par
// défaut) + ouverture automatique dans cette fenêtre au clic sur "Comparaison" (plus de modal).
let _tlCompareSelectedIds = null; // ids cochés en session ; null = pas encore initialisé (tout coché)

// Membres du groupe de la comparaison en cours (figé à l'ouverture, indépendant de la tierlist
// active du mode normal — le menu "Listes" doit continuer à cocher/décocher les mêmes membres
// tant qu'on reste en mode comparaison, même si l'utilisateur ne peut plus changer de tierlist active).
let _tlCompareGroupMembers = null;

function _tlRenderCompareListsMenu() {
  const menu = document.getElementById('tl-compare-lists-menu');
  if (!menu) return;
  const members = _tlCompareGroupMembers || [];
  if (members.length < 2) { menu.innerHTML = ''; return; }

  if (!_tlCompareSelectedIds) _tlCompareSelectedIds = members.map(m => m.id);
  else _tlCompareSelectedIds = _tlCompareSelectedIds.filter(id => members.some(m => m.id === id));
  if (_tlCompareSelectedIds.length === 0) _tlCompareSelectedIds = members.map(m => m.id);

  menu.innerHTML = '';
  members.forEach(m => {
    const isSelected = _tlCompareSelectedIds.includes(m.id);
    const item = document.createElement('label');
    item.className = 'grid-tab tl-dropdown-item' + (isSelected ? ' active' : '');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = isSelected;
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) {
        if (!_tlCompareSelectedIds.includes(m.id)) _tlCompareSelectedIds.push(m.id);
      } else {
        _tlCompareSelectedIds = _tlCompareSelectedIds.filter(id => id !== m.id);
      }
      item.classList.toggle('active', cb.checked);
      _tlOpenCompareInline();
    });
    item.appendChild(cb);
    const nameSpan = document.createElement('span');
    nameSpan.className = 'grid-tab-name';
    nameSpan.textContent = m.name;
    // Ne PAS appeler cb.click() ici : un clic sur un enfant d'un <label> transfère déjà
    // nativement le clic vers son <input> associé — un second cb.click() manuel double le
    // toggle (coché → décoché → recoché), ce qui annule silencieusement le décochage.
    nameSpan.addEventListener('click', e => e.stopPropagation());
    item.appendChild(nameSpan);
    menu.appendChild(item);
  });
}

function _tlOpenCompareInline() {
  const ids = _tlCompareSelectedIds || [];
  const tls = ids.map(id => tlState.tierlists.find(t => t.id === id)).filter(Boolean);
  document.body.classList.add('compare-tierlist-mode');
  tlUpdateUndoBtn();
  _tlUpdateModeBtn();
  if (tls.length === 0) {
    document.title = 'Comparaison';
    _tlCompareTierlists = [];
    const container = document.getElementById('tl-compare-view');
    if (container) container.innerHTML = '';
    return;
  }
  document.title = 'Comparaison : ' + _tlCommonTitlePath(tls);
  _tlRenderCompareView(tls);
}

const _tlCompareListsMenu = document.getElementById('tl-compare-lists-menu');
const _tlCompareBtnLists = document.getElementById('tl-compare-btn-lists');
document.getElementById('tl-compare-btn-lists')?.addEventListener('click', e => {
  e.stopPropagation();
  const opening = _tlCompareListsMenu.classList.contains('hidden');
  if (!opening) { _tlCompareListsMenu.classList.add('hidden'); return; }
  _tlRenderCompareListsMenu();
  positionCtxMenu(_tlCompareListsMenu, null, _tlCompareBtnLists);
  _tlCompareListsMenu.classList.remove('hidden');
});
_tlCompareListsMenu?.addEventListener('click', e => e.stopPropagation());
document.addEventListener('click', () => _tlCompareListsMenu?.classList.add('hidden'));

// Passage en mode Comparaison (bouton Mode, cf _tlSetMode) : toutes les listes du groupe cochées.
function _tlStartCompare() {
  const tl = tlActiveTierlist();
  const members = tl ? _tlGetGroupMembers(tl).filter(m => !m.isTemplate && !m.archived) : [];
  if (members.length < 2) return;
  _tlCompareGroupMembers = members;
  _tlCompareSelectedIds = members.map(m => m.id);
  _tlOpenCompareInline();
}

// ── Menu contextuel tierlist (clic droit sur onglet) ─────────────────────────
function tlOpenManageModal(id, anchorEl, context) {
  const tl = tlState.tierlists.find(t => t.id === id);
  if (!tl) return;
  const ctx = context || 'folders'; // 'folders' | 'dropdown'
  const { addItem, addSep } = _tlMakeCtxMenu(anchorEl, null);
  if (tl.isTemplate) {
    addItem('copy-plus', 'Dupliquer', false, () => tlCopy(id));
    addItem(tl.softArchived ? 'archive-restore' : 'archive', tl.softArchived ? 'Désarchiver' : 'Archiver', false, () => tlToggleArchiveTemplate(id));
    const ceRoot = typeof _tlGroupRoot === 'function' ? _tlGroupRoot(tl) : tl;
    const ceIsActive = state.currentEventTierlistId === (ceRoot ? ceRoot.id : id);
    const ceLabel = ceIsActive ? 'Retirer soirée en cours' : 'Définir comme soirée en cours';
    addItem('party-popper', ceLabel, false, () => confirmSetCurrentEventTierlist(id));
    addSep();
  }
  addItem('pencil', 'Renommer', false, () => tlOpenRenameModal(id));
  if (!tl.isTemplate && ctx !== 'dropdown') addItem('copy-plus', 'Dupliquer', false, () => tlCopy(id));
  // Une tierlist rattachée à un template vivant suit toujours le dossier du template — se déplace via lui.
  if (!(ctx === 'dropdown' && tl.isTemplate) && !_tlHasLiveTemplate(tl)) addItem('move', 'Déplacer', false, () => tlOpenMoveModal(id));
  if (!tl.isTemplate && !tl.templateId) addItem('scroll', 'Convertir en template', false, () => tlConvertToTemplate(id));
  if (!tl.isTemplate) addSep();
  addItem('trash-2', 'Supprimer', true, () => confirmDelete(tl.isTemplate ? `le template "${tl.name}" et toutes ses listes` : `la liste "${tl.name}"`, () => tlDelete(id)));
}

// ── Ouverture de la page Dossiers (onglet Tier List) ──────────────────────────
// openTlSidebar définie plus haut (stub de compat → openFoldersPage('tierlist')).
document.getElementById('tl-empty-btn-folders').addEventListener('click', () => openFoldersPage('tierlist'));

const _tlFoldersSortBtn = document.getElementById('tl-folders-sort-btn');
if (_tlFoldersSortBtn) {
  _tlFoldersSortBtn.addEventListener('click', () => {
    _openSortMenu(_tlFoldersSortBtn, _SORT_MODES, _folderSortMode('tlFoldersSortMode'), mode => {
      localStorage.setItem('tlFoldersSortMode', mode);
      tlRenderList();
    });
  });
}


// Ligne composite pour les dropdowns Template/Tier lists : nom cliquable (switch) + bouton ⋮
// (renommer/dupliquer/archiver/supprimer…, via le même tlOpenManageModal que partout ailleurs).
function _tlAddDropdownSwitchItem(menu, member, isActive, closeMenu, displayName) {
  const item = document.createElement('div');
  item.className = 'grid-tab tl-dropdown-item' + (isActive ? ' active' : '');

  const nameSpan = document.createElement('span');
  nameSpan.className = 'grid-tab-name';
  nameSpan.textContent = displayName || member.name;
  nameSpan.addEventListener('click', () => { closeMenu(); tlSwitch(member.id, false); });
  item.appendChild(nameSpan);

  const ctxBtn = document.createElement('button');
  ctxBtn.className = 'grid-tab-ctx-btn';
  ctxBtn.innerHTML = '<i data-lucide="ellipsis-vertical"></i>';
  ctxBtn.title = 'Options';
  ctxBtn.addEventListener('click', e => {
    e.stopPropagation();
    tlOpenManageModal(member.id, item, 'dropdown');
  });
  item.appendChild(ctxBtn);

  menu.appendChild(item);
}

// Navigue vers un dossier de l'arborescence tierlist. S'il contient au moins un template, ouvre
// directement le plus récent (dernier créé = dernier du tableau, push en fin dans tlCreate) plutôt
// que de désélectionner — sinon reste sur l'écran "gros boutons" du dossier vide.
// async : le template ciblé n'a peut-être encore que son entrée d'index légère (sans tiers/unplaced/
// images) tant que _tlEnsureGroupLoaded n'a pas chargé son groupe — sans cet await, tlRender() pouvait
// tomber sur un objet incomplet et afficher un écran vide (cf. tlSwitch, même garde).
// openTemplate=false (menu Chemin) : affiche le dossier lui-même, sans ouvrir d'office un de ses templates.
async function _tlGoToFolder(folderId, openTemplate = true) {
  _tlExpandFolderAncestors(folderId);
  _tlLocalActiveFolderId = folderId;
  const templatesHere = tlState.tierlists.filter(t => t.isTemplate && !t.archived && (t.folderId || null) === (folderId || null));
  const mostRecent = openTemplate ? (templatesHere[templatesHere.length - 1] || null) : null;
  _tlLocalActiveTierlistId = mostRecent ? mostRecent.id : null;
  _tlLocalNoSelection = !mostRecent;
  saveUserPrefs({ tlActiveFolderId: folderId, tlActiveTierlistId: _tlLocalActiveTierlistId, tlNoSelection: _tlLocalNoSelection });
  if (mostRecent) await _tlEnsureGroupLoaded(_tlGroupRoot(mostRecent).id);
  tlRender();
}

// ── Dropdown Chemin : même navigation que le cadre Dossiers (demandé 2026-11-30) ─────────────────
// Fil d'Ariane "Racine \ …" en haut, seul le contenu du dossier ouvert (_tlPathMenuNavId) est listé :
// ses sous-dossiers puis ses templates. Clic sur un dossier : l'ouvre dans le menu ET l'affiche sur la
// page (sans ouvrir d'office un template) ; clic sur un template : sous-menu de choix (template, liste,
// nouvelle liste). Lignes construites à la main plutôt qu'avec addItem (ligne plate seulement).
let _tlPathMenuNavId = null;
function _tlRenderPathMenuRows(menu, activeFolders, close, resetPathExpansion) {
  menu.querySelectorAll('.tl-path-menu-row, .menu-breadcrumb').forEach(el => el.remove());
  const sortMode = _ensurePathMenuSortBtn(menu, 'tlPathSortMode', () => _tlRenderPathMenuRows(menu, activeFolders, close));

  // Templates à venir (comme les Bingos à venir du menu Chemin Bingo) entre le tri et les dossiers,
  // encadrés de séparateurs ; 3 lignes visibles puis scroll (CSS .path-menu-recent-list). Clic = menu
  // de choix en sous-menu, clic droit = options du template.
  menu.querySelector('.path-menu-recent-block')?.remove();
  const upcoming = _tlUpcomingTemplateRows();
  if (upcoming.length) {
    const activeTlNow = tlActiveTierlist();
    const activeRootNowId = activeTlNow ? _tlGroupRoot(activeTlNow).id : null;
    const block = document.createElement('div');
    block.className = 'path-menu-recent-block';
    const list = document.createElement('div');
    list.className = 'path-menu-recent-list';
    upcoming.forEach(({ f, tpl }) => {
      const row = document.createElement('div');
      row.className = 'tl-path-menu-row' + (tpl.id === activeRootNowId ? ' active' : '');
      const icon = document.createElement('span');
      icon.className = 'tl-path-menu-icon';
      icon.innerHTML = '<i data-lucide="scroll"></i>';
      const name = document.createElement('span');
      name.className = 'tl-path-menu-name';
      name.textContent = _tlFolderPath(f.id) + ' \\ ' + tpl.name;
      row.appendChild(icon);
      row.appendChild(name);
      row.addEventListener('click', ev => { ev.stopPropagation(); _tlOpenCeChoiceMenu(row, tpl); });
      row.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); tlOpenManageModal(tpl.id, row, 'folders'); });
      list.appendChild(row);
    });
    const sepTop = document.createElement('div');
    sepTop.className = 'path-menu-sep';
    const sepBottom = document.createElement('div');
    sepBottom.className = 'path-menu-sep';
    block.appendChild(sepTop);
    block.appendChild(list);
    block.appendChild(sepBottom);
    menu.querySelector('.path-menu-sort').after(block);
  }

  // Le dossier réellement affiché (celui du breadcrumb en haut) : celui de la tierlist/template actif
  // s'il y en a un, sinon _tlLocalActiveFolderId — même source que _tlActiveGroupContext(), utilisée
  // par le dropdown Template. _tlLocalActiveFolderId seul serait souvent obsolète/null ici.
  // À l'ouverture : le dossier qui contient ce qui est affiché (le dossier affiché lui-même, ou celui
  // du template / de la liste affichée).
  if (resetPathExpansion) _tlPathMenuNavId = _tlActiveGroupContext().folderId || null;
  const navFolder = _tlPathMenuNavId ? activeFolders.find(f => f.id === _tlPathMenuNavId) : null;
  if (!navFolder) _tlPathMenuNavId = null;
  const navPath = [];
  for (let cur = navFolder; cur; cur = cur.parentId ? activeFolders.find(f => f.id === cur.parentId) : null) navPath.unshift(cur);

  // Ouvrir un dossier : dans le menu ET sur la page, Racine (null) comprise.
  const openFolder = id => {
    _tlPathMenuNavId = id;
    _tlGoToFolder(id || null, false);
    _tlRenderPathMenuRows(menu, activeFolders, close);
  };
  (menu.querySelector('.path-menu-recent-block') || menu.querySelector('.path-menu-sort')).after(_menuBreadcrumbEl(navPath, openFolder, true));

  // Un dossier reste toujours un dossier (jamais confondu avec son template, même s'il n'en a qu'un) :
  // ses templates sont listés quand il est ouvert dans le menu.
  const templatesOf = folderId => _sortFoldersList(tlState.tierlists.filter(t => t.isTemplate && !t.archived && (t.folderId || null) === (folderId || null)), sortMode);
  const activeTl = tlActiveTierlist();
  const activeRootId = activeTl ? _tlGroupRoot(activeTl).id : null;

  const buildTemplateRow = tpl => {
    const row = document.createElement('div');
    row.className = 'tl-path-menu-row' + (tpl.id === activeRootId ? ' active' : '') + (tpl.softArchived ? ' is-archived' : '');
    const icon = document.createElement('span');
    icon.className = 'tl-path-menu-icon';
    icon.innerHTML = '<i data-lucide="scroll"></i>';
    row.appendChild(icon);
    const name = document.createElement('span');
    name.className = 'tl-path-menu-name';
    name.textContent = tpl.name;
    row.appendChild(name);
    // Clic : demander où aller (template, une de ses listes, nouvelle liste) dans un sous-menu à côté
    // du menu Chemin, qui reste ouvert (stopPropagation ; cf _tlOpenCeChoiceMenu / _tlMakeCtxMenu).
    row.addEventListener('click', ev => {
      ev.stopPropagation();
      _tlOpenCeChoiceMenu(row, tpl);
    });
    // Clic droit : menu d'options du template (même menu que la page Dossiers), en sous-menu : le menu
    // Chemin reste ouvert (cf _tlMakeCtxMenu). stopPropagation : sinon le clic droit, en remontant au
    // document, fermerait le menu Chemin.
    row.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); tlOpenManageModal(tpl.id, row, 'folders'); });
    return row;
  };

  const buildRow = folder => {
    const row = document.createElement('div');
    row.className = 'tl-path-menu-row' + (folder.softArchived ? ' is-archived' : '');

    const icon = document.createElement('span');
    icon.className = 'tl-path-menu-icon';
    icon.innerHTML = '<i data-lucide="folder"></i>';
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'tl-path-menu-name';
    name.textContent = folder.name;
    row.appendChild(name);

    // stopPropagation : sinon le clic atteindrait le onDocClick de _tlMakeCtxMenu, qui fermerait le
    // menu (seul un clic extérieur au menu le referme).
    row.addEventListener('click', ev => { ev.stopPropagation(); openFolder(folder.id); });
    // Clic droit : menu d'options du dossier (même menu que la page Dossiers).
    row.addEventListener('contextmenu', ev => { ev.preventDefault(); ev.stopPropagation(); tlOpenFolderManageModal(folder.id, row); });
    return row;
  };

  const subFolders = _sortFoldersList(activeFolders.filter(f => (f.parentId || null) === (_tlPathMenuNavId || null)), sortMode);
  const templates = templatesOf(_tlPathMenuNavId);
  subFolders.forEach(f => menu.appendChild(buildRow(f)));
  templates.forEach(tpl => menu.appendChild(buildTemplateRow(tpl)));

  if (subFolders.length === 0 && templates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'tl-path-menu-row';
    empty.style.cssText = 'opacity:0.6;cursor:default;';
    empty.textContent = 'Aucun dossier ici';
    menu.appendChild(empty);
  }
  if (window.lucide) lucide.createIcons({ root: menu });
}

const _tlBtnPathDropdown = document.getElementById('tl-btn-path-dropdown');
if (_tlBtnPathDropdown) {
  _tlBtnPathDropdown.addEventListener('click', e => {
    e.stopPropagation();
    const { menu, close } = _tlMakeCtxMenu(_tlBtnPathDropdown, null);
    menu.classList.add('path-menu');
    // Clics dans le menu (fil d'Ariane, séparateurs, zones vides) : ne le ferment jamais.
    menu.addEventListener('click', ev => ev.stopPropagation());
    const activeFolders = (tlState.folders || []).filter(f => !f.archived);
    _tlRenderPathMenuRows(menu, activeFolders, close, true);
    // Redessin après une action de son sous-menu clic droit (ex. Dupliquer), cf _tlMakeCtxMenu.
    menu._rerender = () => _tlRenderPathMenuRows(menu, (tlState.folders || []).filter(f => !f.archived), close);
    // Repositionne SOUS le gros bouton, comme le gros Chemin Bingo (haut fixe, scroll interne).
    _positionMenuBelow(menu, _tlBtnPathDropdown);
  });
}

// Clic droit sur les gros boutons Chemin et Liste : menu d'options ouvert au curseur (comme le gros Chemin
// Bingo). Fausse ancre = point cliqué (_tlMakeCtxMenu ne lit que son getBoundingClientRect).
function _tlCursorAnchor(e) {
  return { getBoundingClientRect: () => ({ top: e.clientY, bottom: e.clientY, left: e.clientX, right: e.clientX, width: 0, height: 0 }) };
}
// Chemin : options du template affiché (dernier élément du chemin), sinon du dossier affiché.
_tlBtnPathDropdown?.addEventListener('contextmenu', e => {
  e.preventDefault();
  e.stopPropagation();
  const { tl, root, folderId } = _tlActiveGroupContext();
  if (tl && root) tlOpenManageModal(root.id, _tlCursorAnchor(e), 'folders');
  else if (folderId) tlOpenFolderManageModal(folderId, _tlCursorAnchor(e));
});

// ── Dropdown Tier lists : liste les tier lists du groupe actif + option "Nouvelle" ──
const _tlBtnTierlistDropdown = document.getElementById('tl-btn-tierlist-dropdown');
if (_tlBtnTierlistDropdown) {
  _tlBtnTierlistDropdown.addEventListener('click', e => {
    e.stopPropagation();
    const { tl, root } = _tlActiveGroupContext();
    if (!root) return;
    const members = tlState.tierlists.filter(t => !t.archived && t.templateId === root.id);
    const { menu, addItem, addSep, close } = _tlMakeCtxMenu(_tlBtnTierlistDropdown, null);
    _tlAddDropdownSwitchItem(menu, root, !!tl && root.id === tl.id, close, '(Template)');
    addSep();
    members.forEach(member => _tlAddDropdownSwitchItem(menu, member, !!tl && member.id === tl.id, close));
    if (members.length) addSep();
    addItem('', '+ Tier list', 'green', () => tlOpenGenerateFromTemplateModal(root.id));
    if (window.lucide) lucide.createIcons({ root: menu });
    _positionMenuBelow(menu, _tlBtnTierlistDropdown);
  });
  // Clic droit : options de la liste affichée (même menu que le ⋮ de son menu Liste).
  _tlBtnTierlistDropdown.addEventListener('contextmenu', e => {
    e.preventDefault();
    e.stopPropagation();
    const tl = tlActiveTierlist();
    if (tl) tlOpenManageModal(tl.id, _tlCursorAnchor(e), 'dropdown');
  });
}

// Fermer le menu contextuel TL actif sur Escape
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && _tlActiveCtxMenu) { _tlActiveCtxMenu.remove(); _tlActiveCtxMenu = null; }
});

// Désélectionner l'image en cliquant ailleurs — patch ciblé (retrait de la classe CSS) plutôt
// qu'un tlRender() complet, même principe que le clic de sélection dans tlBuildImgCard.
// Exceptions : clic dans le zoom (boutons d'envoi) et click qui suit sa fermeture par le fond
// (_tlZoomCloseGuard) — zoomer sélectionne l'élément, il doit le rester (cf _tlOpenImgZoom).
let _tlZoomCloseGuard = false;
document.addEventListener('click', e => {
  if (_tlZoomCloseGuard) { _tlZoomCloseGuard = false; return; }
  if (e.target.closest('#tl-modal-img-zoom')) return;
  if (_tlSelectedImgId && !e.target.closest('.tl-img-card, .tl-slideshow-item')) {
    document.querySelectorAll('.tl-img-card.selected').forEach(c => c.classList.remove('selected'));
    document.querySelectorAll('.tl-slideshow-item--selected').forEach(c => c.classList.remove('tl-slideshow-item--selected'));
    _tlSelectedImgId = null;
  }
});

// Supprimer l'image sélectionnée avec Suppr/Retour arrière
document.addEventListener('keydown', e => {
  if ((e.key === 'Delete' || e.key === 'Backspace') && _tlSelectedImgId) {
    const tag = document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    // Zoom ouvert : rien de supprimé sous l'image agrandie (Suppr marche après sa fermeture).
    if (!document.getElementById('tl-modal-img-zoom')?.classList.contains('hidden')) return;
    const tl = tlActiveTierlist();
    if (!tl) return;
    const img = tlFindImage(tl, _tlSelectedImgId);
    if (!img) return;
    e.preventDefault();
    const imgId = _tlSelectedImgId;
    _tlSelectedImgId = null;
    tlDeleteImage(tl, imgId);
  }
});

// ── Listeners ─────────────────────────────────────────────────────────────────
// "+ Template" du panneau de contrôle (page d'accueil) : même mécanisme que "+ Bingo"
// (_homeNewGridAfterFolder) — template + sa première liste générée en une seule action.
// Racine par défaut (null) ; l'utilisateur choisit l'emplacement réel dans la modal.
// Page Dossiers (gros "+ Template" et petit du cadre) : emplacement prérempli = chemin affiché.
document.getElementById('tl-btn-new-template-small').addEventListener('click', () => tlOpenNewTemplateModal(_tlFoldersNavFolderId || null, true));
document.getElementById('tl-empty-btn-new').addEventListener('click', () => tlOpenNewTemplateModal(_tlCurrentSelectedFolderId()));
document.getElementById('tl-empty-btn-folder').addEventListener('click', () => tlOpenFolderModal('create', null, '', _tlCurrentSelectedFolderId()));

tlModalNewConfirm.addEventListener('click', tlConfirmNewModal);
tlModalNewInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') tlConfirmNewModal();
  if (e.key === 'Escape') tlModalNew.classList.add('hidden');
});

// (tlCloseManageModal supprimé — remplacé par menus contextuels dynamiques)

// ── Modal "Déplacer" ──────────────────────────────────────────────────────────
let _tlMoveTargetId = null;
let _tlMoveTargetType = 'tierlist'; // 'tierlist' | 'folder'
const tlModalMove        = document.getElementById('tl-modal-move');
const tlModalMoveSelect  = document.getElementById('tl-modal-move-select');
const tlModalMoveConfirm = document.getElementById('tl-modal-move-confirm');

function tlOpenMoveModal(id) {
  const tl = tlState.tierlists.find(t => t.id === id);
  if (!tl) return;
  // Une tierlist rattachée à un template vivant se déplace uniquement via son template.
  if (_tlHasLiveTemplate(tl)) { tlOpenMoveModal(tl.templateId); return; }
  _tlMoveTargetId = id;
  _tlMoveTargetType = 'tierlist';
  document.getElementById('tl-modal-move-title').textContent = 'Déplacer "' + tl.name + '"';
  tlPopulateFolderSelect(tlModalMoveSelect, tl.folderId || '');
  tlModalMoveSelect.options[0].textContent = '— Aucun dossier (racine) —';
  const moveDropdownBtn = document.getElementById('tl-modal-move-dropdown-btn');
  if (moveDropdownBtn) _setupFolderTreeDropdown(tlModalMoveSelect, moveDropdownBtn, _tlBuildFolderTree(), '— Aucun dossier (racine) —', 'fp_tlmovemodal_collapsed', null, true);
  tlModalMove.classList.remove('hidden');
}

function tlOpenMoveFolderModal(id) {
  const folder = (tlState.folders || []).find(f => f.id === id);
  if (!folder) return;
  _tlMoveTargetId = id;
  _tlMoveTargetType = 'folder';
  document.getElementById('tl-modal-move-title').textContent = 'Déplacer "' + folder.name + '"';
  tlPopulateFolderSelect(tlModalMoveSelect, folder.parentId || '', id);
  tlModalMoveSelect.options[0].textContent = '— Racine (aucun parent) —';
  // Arbre sans le dossier déplacé ni ses descendants (mêmes exclusions que le select).
  const moveDropdownBtn = document.getElementById('tl-modal-move-dropdown-btn');
  if (moveDropdownBtn) _setupFolderTreeDropdown(tlModalMoveSelect, moveDropdownBtn, _tlBuildFolderTree(id), '— Racine (aucun parent) —', 'fp_tlmovemodal_collapsed', null, true);
  tlModalMove.classList.remove('hidden');
}

tlModalMoveConfirm.addEventListener('click', () => {
  if (!_tlMoveTargetId) return;
  const targetId = tlModalMoveSelect.value || null;
  tlModalMove.classList.add('hidden');
  if (_tlMoveTargetType === 'folder') {
    tlMoveFolderToParent(_tlMoveTargetId, targetId);
  } else {
    tlMoveTierlistToFolder(_tlMoveTargetId, targetId);
  }
  _tlMoveTargetId = null;
});

tlBtnAddTier.addEventListener('click', () => {
  const tl = tlActiveTierlist();
  if (tl) tlOpenTiersSourceModal(tl.id);
});

// Bouton "Preset tiers" de la page Dossiers (pas de tierlist active dans ce contexte) : ouvre la
// même modale en mode standalone (cf TL_PRESETS_STANDALONE) — gestion des presets enregistrés
// (créer/modifier/supprimer) uniquement, sans rien qui suppose une tierlist cible.
document.getElementById('folders-page-btn-presets-tiers').addEventListener('click', () => {
  tlOpenTiersSourceModal(TL_PRESETS_STANDALONE);
});
tlModalTierConfirm.addEventListener('click', tlConfirmTierModal);
tlModalTierLabel.addEventListener('keydown', e => {
  if (e.key === 'Enter') tlConfirmTierModal();
  if (e.key === 'Escape') { tlModalTier.classList.add('hidden'); tlTierModalCtx = null; }
});
tlModalTierColor.addEventListener('input', () => {
  tlTierSelectedColor = tlModalTierColor.value;
  tlColorSwatches.querySelectorAll('.tl-swatch').forEach(s => s.classList.remove('selected'));
});

// Init swatches au démarrage
tlInitSwatches();

// ── Ajout rapide d'une carte texte (barre inline, couleur fixe) ──────────────
const TL_TEXT_CARD_COLOR = '#3a3a42';

async function _tlAddTextCard(tl, text) {
  const maxImages = await _tlEnsureCapacity(tl, 1);
  tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await (cf. tlCopy/tlDelete)
  const root = _tlGroupRoot(tl);
  if (!root.images) root.images = [];
  if (root.images.length >= maxImages) {
    uiAlert(`Limite atteinte — maximum ${maxImages} éléments par groupe.`, 'Limite atteinte');
    return;
  }
  const img = { id: uid(), type: 'text', name: text, color: TL_TEXT_CARD_COLOR, updatedAt: Date.now() };
  _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'addImage', imgId: img.id });
  root.images.push(img);
  _tlGetGroupMembers(tl).forEach(member => {
    if (!member.unplaced.includes(img.id)) member.unplaced.push(img.id);
  });
  tlTouchFolderChain(_tlEffectiveFolderId(tl));
  tlSave(root.id);
  tlRender();
  tlAddTextInput.value = '';
  tlAddTextInput.focus();
}

// ── Génération de tierlists depuis un template (façon Bingo Jérôme/Adrien/Damien) ──
const tlModalGenerate        = document.getElementById('tl-modal-generate-from-template');
const tlGenerateNameInput    = document.getElementById('tl-generate-name-input');
const tlBtnConfirmGenerate   = document.getElementById('tl-btn-confirm-generate');

let _tlGenerateTemplateId = null;

function tlOpenGenerateFromTemplateModal(templateId) {
  _tlGenerateTemplateId = templateId;
  tlGenerateNameInput.value = '';
  document.querySelectorAll('#tl-modal-generate-from-template .grid-name-preset-check input')
    .forEach(cb => { cb.checked = false; });
  tlModalGenerate.classList.remove('hidden');
}

function _tlCreateFromTemplate(templateId, name) {
  const template = tlState.tierlists.find(t => t.id === templateId);
  if (!template) return null;
  // Pas de copie des images : la tierlist générée lit les éléments du template en continu (_tlGetGroupImages)
  const copy = tlDefaultTierlist(name, false);
  copy.templateId = templateId;
  // Pas de folderId propre : elle suit toujours dynamiquement celui du template (_tlEffectiveFolderId)
  copy.unplaced = (template.unplaced || []).slice();
  // Conserve les tiers (labels/couleurs) définis sur le template, plutôt que les tiers par défaut
  copy.tiers = (template.tiers || []).map(t => ({ id: uid(), label: t.label, color: t.color, items: [] }));
  tlState.tierlists.push(copy);
  // Nouvelle liste dans un template archivé : le désarchive (+ ses dossiers), comme "+ Grille" côté Bingo.
  template.softArchived = false;
  _tlUnarchiveFolderChain(template.folderId);
  tlTouchFolderChain(template.folderId);
  return copy;
}

function tlConfirmGenerateFromTemplate() {
  if (!_tlGenerateTemplateId) return;
  const checked = [...document.querySelectorAll('#tl-modal-generate-from-template .grid-name-preset-check input:checked')].map(cb => cb.value);
  tlModalGenerate.classList.add('hidden');
  const templateId = _tlGenerateTemplateId;
  let lastCreated = null;
  if (checked.length > 0) {
    checked.forEach(name => { lastCreated = _tlCreateFromTemplate(templateId, name); });
  } else {
    const name = tlGenerateNameInput.value.trim();
    if (!name) return;
    lastCreated = _tlCreateFromTemplate(templateId, name);
  }
  if (lastCreated) {
    _tlLocalActiveTierlistId = lastCreated.id;
    _tlLocalNoSelection = false;
    saveUserPrefs({ tlActiveTierlistId: lastCreated.id, tlNoSelection: false });
  }
  _tlGenerateTemplateId = null;
  tlSave(templateId); // le template est la root du groupe : les tierlists générées y sont rattachées
  tlRender();
}

tlBtnConfirmGenerate.addEventListener('click', tlConfirmGenerateFromTemplate);
tlGenerateNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') tlConfirmGenerateFromTemplate();
  if (e.key === 'Escape') tlModalGenerate.classList.add('hidden');
});

// (tlBtnImportImages supprimé — le bouton est maintenant dans le panneau images non placées)
tlFileInput.addEventListener('change', () => { if (tlFileInput.files.length) tlImportImages(tlFileInput.files); tlFileInput.value = ''; });

tlBtnReset.addEventListener('click', tlReset);
tlBtnUndo.addEventListener('click', tlUndo);
const _tlModalConfirmReset = document.getElementById('tl-modal-confirm-reset');
document.getElementById('tl-btn-confirm-reset').addEventListener('click', () => { _tlModalConfirmReset.classList.add('hidden'); _tlDoReset(); });

function tlRenderTrashList() {
  const container = tlTrashList;
  container.innerHTML = '';
  const trash = tlState.trash || [];
  if (trash.length === 0) {
    container.innerHTML = '<p class="archived-empty">La corbeille est vide.</p>';
    return;
  }

  const treeNodes = []; // { key, label, folderEntry, tierlists: [{ name, origIdx, fromParent }] }
  function _getOrCreateNode(key, label) {
    let node = treeNodes.find(n => n.key === key);
    if (!node) { node = { key, label, folderEntry: null, tierlists: [] }; treeNodes.push(node); }
    return node;
  }

  const separateTlIds = new Set(
    trash.filter(e => e.type === 'tierlist').map(e => e.data?.id).filter(Boolean)
  );

  trash.forEach((entry, origIdx) => {
    if (entry.type === 'folder') {
      const node = _getOrCreateNode('__f__' + origIdx, entry.data?.name || '?');
      node.folderEntry = { entry, origIdx };
      (entry.data?._tierlists || []).forEach(tl => {
        if (!separateTlIds.has(tl.id)) node.tierlists.push({ name: tl.name + _tlContextLabel(tl, false), fromParent: true });
      });
    } else if (entry.type === 'tierlist') {
      const pf = entry.folderId ? (tlState.folders || []).find(f => f.id === entry.folderId) : null;
      const key = entry.folderId ? entry.folderId : '__root__';
      const node = _getOrCreateNode(key, pf ? pf.name : (entry.folderId ? '(dossier supprimé)' : '— Sans dossier —'));
      const canRestore = !entry.folderId || !!pf;
      node.tierlists.push({ name: (entry.data?.name || '?') + _tlContextLabel(entry.data || {}, false), origIdx, fromParent: false, canRestore });
    }
  });

  treeNodes.forEach(node => {
    const children = document.createElement('div');
    children.className = 'tree-children tree-hidden';
    let collapsed = true;
    const row = _makeTreeNode(node.label, 0, collapsed, () => {
      collapsed = !collapsed;
      row.querySelector('.tree-arrow').classList.toggle('collapsed', collapsed);
      children.classList.toggle('tree-hidden', collapsed);
    });
    if (node.folderEntry) {
      row.appendChild(_makeArchiveButtons([{
        text: '<i data-lucide="corner-down-left"></i> Restaurer', cls: 'restore',
        onClick: () => { tlTrashRestore(node.folderEntry.origIdx); }
      }]));
    }
    container.appendChild(row);
    container.appendChild(children);

    node.tierlists.forEach(tl => {
      const actions = tl.fromParent ? [] : [{
        text: '<i data-lucide="corner-down-left"></i> Restaurer', cls: 'restore',
        disabled: !tl.canRestore,
        onClick: () => { tlTrashRestore(tl.origIdx); }
      }];
      children.appendChild(_makeLeafRow(tl.name, 1, actions));
    });
  });
  if (window.lucide) lucide.createIcons({ root: container });
}

document.getElementById('tl-btn-export-images')?.addEventListener('click', tlExportImages);

tlShowLabelsToggle.addEventListener('click', () => {
  const tl = tlActiveTierlist();
  const currentlyShown = _tlLocalShowLabels !== null ? _tlLocalShowLabels : !!(tl && tl.showLabels);
  _tlLocalShowLabels = !currentlyShown;
  _tlUpdateShowLabelsBtn(_tlLocalShowLabels);
  saveUserPrefs({ tlShowLabels: _tlLocalShowLabels });
  tlRender();
});

// "Rangée unique" : simple classe CSS sur <body> (pas de re-rendu), valable dans tous les modes
// (Classique, Comparaison ; toujours forcée en Diaporama, cf style.css body.tl-slideshow-mode), cf style.css .tl-single-row
function _tlApplySingleRow() {
  document.body.classList.toggle('tl-single-row', _tlLocalSingleRow);
  ['tl-single-row-toggle', 'tl-compare-single-row-toggle'].forEach(id => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.innerHTML = `<i data-lucide="${_tlLocalSingleRow ? 'square-check' : 'square'}"></i> Rangée unique`;
    if (window.lucide) lucide.createIcons({ root: btn });
  });
}
// Recherche dans les tiers : cache (classe tl-search-hidden) les cartes des tiers dont le nom ne
// contient pas le texte — Classique et Comparaison ; jamais les Non placés (leur propre recherche).
// Les cartes restent dans le DOM (cf _tlMoveImageCard) ; les nouvelles cartes suivent via tlBuildImgCard.
function _tlApplyTierSearch() {
  document.querySelectorAll('.tl-tier-images > .tl-img-card').forEach(card => {
    card.classList.toggle('tl-search-hidden', !!_tlTierSearchText && !(card.dataset.searchName || '').includes(_tlTierSearchText));
  });
}
// Dépôt dans un tier pendant une recherche : _tlComputeDropIndex ignore les cartes cachées, son index
// ne correspond donc plus à tier.items → on se repère sur la carte visible suivante (ou la dernière).
function _tlTierInsertIdx(tier, idx, cards) {
  if (!_tlTierSearchText) return idx;
  const next = cards[idx];
  if (next) { const i = tier.items.indexOf(next.dataset.imgId); if (i !== -1) return i; }
  const last = cards[cards.length - 1];
  if (last && idx >= cards.length) { const i = tier.items.indexOf(last.dataset.imgId); if (i !== -1) return i + 1; }
  return Math.min(idx, tier.items.length);
}
document.getElementById('tl-tier-search')?.addEventListener('input', e => {
  _tlTierSearchText = _searchNorm(e.target.value.trim());
  _tlApplyTierSearch();
});

['tl-single-row-toggle', 'tl-compare-single-row-toggle'].forEach(id => {
  document.getElementById(id)?.addEventListener('click', () => {
    _tlLocalSingleRow = !_tlLocalSingleRow;
    _tlApplySingleRow();
    saveUserPrefs({ tlSingleRow: _tlLocalSingleRow });
  });
});

if (tlUnplacedShowLabelsToggle) {
  tlUnplacedShowLabelsToggle.addEventListener('click', () => {
    const tl = tlActiveTierlist();
    const currentlyShown = _tlLocalUnplacedShowLabels !== null ? _tlLocalUnplacedShowLabels : !!(tl && tl.showLabels);
    _tlLocalUnplacedShowLabels = !currentlyShown;
    _tlUpdateUnplacedShowLabelsBtn(_tlLocalUnplacedShowLabels);
    saveUserPrefs({ tlUnplacedShowLabels: _tlLocalUnplacedShowLabels });
    tlRender();
  });
}

// Synchronise un curseur de taille d'images avec son input number associé (deux sens).
// `onChange` (aperçu local, throttlé) s'exécute pendant le glissement ; `onCommit` (sauvegarde
// Firebase) seulement au relâchement — même principe que les autres sliders du projet : ne pas
// écrire dans Firebase à chaque pixel de déplacement, seulement au `change`.
function _tlWireImgSizeControls(slider, valueInput, onChange, onCommit) {
  const clamp = v => Math.max(100, Math.min(200, v));
  // L'event 'input' peut se déclencher bien plus vite que 60fps pendant un glissement de curseur ;
  // onChange() appelle tlRender() (reconstruction complète des tiers) donc on le limite à une fois
  // par frame via requestAnimationFrame, sinon chaque micro-mouvement de souris relance un rendu
  // complet — lag important sur PC faible en particulier.
  let rafPending = false;
  slider.addEventListener('input', () => {
    const v = clamp(parseInt(slider.value));
    if (valueInput) valueInput.value = v;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      onChange(clamp(parseInt(slider.value)));
    });
  });
  slider.addEventListener('change', () => onCommit(clamp(parseInt(slider.value))));
  if (valueInput) {
    valueInput.addEventListener('change', () => {
      const n = parseInt(valueInput.value);
      const v = clamp(isNaN(n) ? parseInt(slider.value) : n);
      slider.value = v;
      valueInput.value = v;
      onChange(v);
      onCommit(v);
    });
  }
}

const tlImgSizeValueInput = document.getElementById('tl-img-size-value-input');
_tlWireImgSizeControls(tlImgSizeSlider, tlImgSizeValueInput,
  v => _tlPreviewImgSize(v),
  v => { saveUserPrefs({ tlImgSize: v }); tlRender(); }
);

if (tlUnplacedImgSizeSlider) {
  const tlUnplacedImgSizeValueInput = document.getElementById('tl-unplaced-img-size-value-input');
  _tlWireImgSizeControls(tlUnplacedImgSizeSlider, tlUnplacedImgSizeValueInput,
    v => _tlPreviewUnplacedImgSize(v),
    v => { saveUserPrefs({ tlUnplacedImgSize: v }); tlRender(); }
  );
}

// Poignée de répartition (#tl-split-handle, barre verticale sur toute la hauteur, entre les cadres
// Tiers et Non placés) : glisser horizontalement règle --tl-split (largeur des tiers en % du corps
// éditeur, le reste va aux non placés). Aperçu local pendant le glissement (throttle rAF), sauvegarde
// des prefs au relâchement seulement — même règle que les sliders (CLAUDE.md : Firebase au `change`
// seul, jamais à l'`input`).
// Bornes en pixels : chaque cadre doit toujours pouvoir montrer 2 images à la taille max (200 px).
// Mêmes valeurs que min-width/max-width de .tl-tiers-zone dans style.css (620 px / 470 px + gap 16).
const TL_SPLIT_MIN = 5;
const TL_SPLIT_MAX = 95;
const TL_SPLIT_TIERS_MIN_PX = 620;
const TL_SPLIT_UNPLACED_MIN_PX = 470 + 16;
function _tlApplySplit(value) {
  let min = TL_SPLIT_MIN, max = TL_SPLIT_MAX;
  const w = tlEditorBody ? tlEditorBody.clientWidth : 0;
  if (w > 0) {
    min = Math.max(min, TL_SPLIT_TIERS_MIN_PX / w * 100);
    max = Math.min(max, (w - TL_SPLIT_UNPLACED_MIN_PX) / w * 100);
    if (max < min) max = min; // écran trop étroit pour les deux : le cadre Tiers garde son minimum
  }
  _tlLocalSplit = Math.max(min, Math.min(max, value));
  document.documentElement.style.setProperty('--tl-split', _tlLocalSplit);
}
const tlSplitHandle = document.getElementById('tl-split-handle');
if (tlSplitHandle) {
  let dragging = false, startX = 0, startSplit = 60, lastX = 0, rafPending = false;
  // Décalage relatif au point de départ (pas la position absolue du pointeur) : la poignée ne
  // "saute" pas au premier mouvement.
  const splitAt = x => startSplit + (x - startX) / tlEditorBody.clientWidth * 100;
  tlSplitHandle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    startX = lastX = e.clientX;
    // Départ = largeur réellement affichée (une valeur enregistrée hors bornes est bridée par le CSS :
    // partir d'elle créerait une zone morte au début du glissement).
    const tiersZone = document.getElementById('tl-tiers-zone');
    startSplit = (tiersZone && tlEditorBody.clientWidth > 0)
      ? tiersZone.getBoundingClientRect().width / tlEditorBody.clientWidth * 100
      : (_tlLocalSplit !== null ? _tlLocalSplit : 60);
    tlSplitHandle.setPointerCapture(e.pointerId);
    document.body.classList.add('tl-split-dragging');
  });
  tlSplitHandle.addEventListener('pointermove', e => {
    if (!dragging) return;
    lastX = e.clientX;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (dragging) _tlApplySplit(splitAt(lastX));
    });
  });
  const endDrag = e => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('tl-split-dragging');
    _tlApplySplit(splitAt(e.clientX));
    saveUserPrefs({ tlSplit: _tlLocalSplit });
  };
  tlSplitHandle.addEventListener('pointerup', endDrag);
  tlSplitHandle.addEventListener('pointercancel', endDrag);
}

const tlCompareImgSizeSlider = document.getElementById('tl-compare-img-size-slider');
if (tlCompareImgSizeSlider) {
  const tlCompareImgSizeValueInput = document.getElementById('tl-compare-img-size-value-input');
  _tlWireImgSizeControls(tlCompareImgSizeSlider, tlCompareImgSizeValueInput, v => {
    _tlCompareImgSize = v;
    _tlRenderCompareView(null);
  }, () => {});
}

const tlModalTrashOverlay = document.getElementById('tl-modal-trash-overlay');

async function tlOpenTrashUnified() {
  tlModalTrash.classList.add('open');
  tlModalTrashOverlay.classList.add('open');
  await _tlEnsureTrashLoaded();
  tlRenderTrashList();
}
function tlCloseTrashUnified() {
  tlModalTrash.classList.remove('open');
  tlModalTrashOverlay.classList.remove('open');
  tlTrashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('tl-btn-trash-empty-all').classList.remove('hidden');
}
tlModalTrashOverlay.addEventListener('click', tlCloseTrashUnified);

// Confirmation inline (remplace le bouton "Vider" sur place, jamais un modal par-dessus le drawer
// Corbeille) : cf. btn-trash-empty-all pour le pendant Bingo.
document.getElementById('tl-btn-trash-empty-all').addEventListener('click', (e) => {
  if ((tlState.trash || []).length === 0) return;
  e.currentTarget.classList.add('hidden');
  tlTrashEmptyConfirmInline.classList.remove('hidden');
});
document.getElementById('tl-btn-cancel-trash-empty').addEventListener('click', () => {
  tlTrashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('tl-btn-trash-empty-all').classList.remove('hidden');
});
document.getElementById('tl-btn-confirm-trash-empty').addEventListener('click', () => {
  tlTrashEmpty();
  tlTrashEmptyConfirmInline.classList.add('hidden');
  document.getElementById('tl-btn-trash-empty-all').classList.remove('hidden');
  tlRenderTrashList();
});

function _tlCancelRenameImgModal() {
  const afterConfirm = tlRenameImgContext && tlRenameImgContext.isNew ? tlRenameImgContext.afterConfirm : null;
  tlModalImgName.classList.add('hidden');
  tlModalImgNameInput.placeholder = "Nom de l'image...";
  tlRenameImgContext = null;
  if (afterConfirm) afterConfirm();
}
tlModalImgNameConfirm.addEventListener('click', tlConfirmRenameImg);
tlModalImgNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') tlConfirmRenameImg();
  if (e.key === 'Escape') _tlCancelRenameImgModal();
});

// Drag & drop global — images depuis le bureau
tlUnplacedZone.addEventListener('dragover', tlDragOver);
tlUnplacedZone.addEventListener('drop', e => {
  e.preventDefault();
  tlUnplacedZone.classList.remove('drag-over');
  // Si on drop des fichiers depuis le bureau
  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    tlImportImages(e.dataTransfer.files);
    return;
  }
  tlDrop(e, '__unplaced__');
});
tlUnplacedZone.addEventListener('dragleave', tlDragLeave);

// "Tri" est un mode persistant, personnel à chaque utilisateur et propre à chaque liste (prefs
// Firebase users/<uid>/prefs/tlUnplacedSortByList) : il ne touche jamais tl.unplaced (partagé), il
// ne fait que trier l'affichage — les éléments ajoutés ensuite sont donc triés eux aussi.
tlUnplacedSortBtn.addEventListener('click', () => {
  const tl = tlActiveTierlist();
  if (!tl) return;
  _openSortMenu(tlUnplacedSortBtn, _TL_UNPLACED_SORT_MODES, _tlUnplacedSortMode(tl), mode => {
    // A→Z = défaut : rien de stocké ; "Manuel" est donc stocké explicitement.
    if (mode === 'alpha') delete _tlLocalUnplacedSortByList[tl.id];
    else _tlLocalUnplacedSortByList[tl.id] = mode;
    saveUserPrefs({ ['tlUnplacedSortByList/' + tl.id]: mode === 'alpha' ? null : mode });
    tlRender();
  });
});

// ── Afficher/masquer le cadre "Éléments non placés" (tierlist normale uniquement) ──
const tlBtnToggleUnplaced = document.getElementById('tl-btn-toggle-unplaced');
function _tlUpdateToggleUnplacedBtn() {
  if (!tlBtnToggleUnplaced) return;
  tlBtnToggleUnplaced.innerHTML = _tlLocalUnplacedHidden
    ? '<i data-lucide="eye"></i> Non placés'
    : '<i data-lucide="eye-off"></i> Non placés';
  tlBtnToggleUnplaced.title = _tlLocalUnplacedHidden ? 'Afficher le cadre Éléments non placés' : 'Masquer le cadre Éléments non placés';
  if (window.lucide) lucide.createIcons({ root: tlBtnToggleUnplaced });
}
if (tlBtnToggleUnplaced) {
  tlBtnToggleUnplaced.addEventListener('click', () => {
    _tlLocalUnplacedHidden = !_tlLocalUnplacedHidden;
    saveUserPrefs({ tlUnplacedHidden: _tlLocalUnplacedHidden });
    tlEditorBody.classList.toggle('tl-unplaced-hidden', _tlLocalUnplacedHidden);
    _tlUpdateToggleUnplacedBtn();
  });
}

// ── Ajout d'images / texte (barre du header non placés) ───────────────────────
tlBtnAddImage.addEventListener('click', () => _tlShowImportMenu(tlBtnAddImage));
tlAddTextInput.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const tl = tlActiveTierlist();
    const text = tlAddTextInput.value.trim();
    if (!tl || !text) return;
    _tlAddTextCard(tl, text);
  }
});
// Sert aussi de barre de recherche (même principe que le panneau Cases, cf. renderElements) :
// filtre la zone "Non placés" en direct, sans jamais toucher tl.unplaced.
tlAddTextInput.addEventListener('input', () => {
  const tl = tlActiveTierlist();
  if (tl) tlRenderUnplaced(tl);
});

// ── Coller depuis le presse-papier ────────────────────────────────────────────
document.addEventListener('paste', async e => {
  let tl = tlActiveTierlist();
  if (!tl) return;
  // Vérifier qu'on est sur la page tierlist
  const tlPage = document.getElementById('page-tierlist');
  if (!tlPage.classList.contains('active')) return;
  // Ignorer si on est dans un champ texte
  const tag = document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  const imageItems = Array.from(items).filter(it => it.type.startsWith('image/'));
  if (imageItems.length === 0) return;
  // getAsFile() avant l'await : le presse-papier de l'événement n'est plus lisible ensuite.
  const imageFiles = imageItems.map(it => it.getAsFile());

  // Les images appartiennent au groupe (template), pas à une tierlist individuelle — sans passer
  // par root.images + _tlGetGroupMembers (comme tlImportImages / _tlPasteFromClipboard / _tlAddTextCard),
  // l'image collée n'était visible que dans tl.images (jamais lu par tlFindImage, qui lit toujours
  // _tlGetGroupImages = root.images) et jamais ajoutée aux autres membres du groupe : image "fantôme"
  // invisible de tous, et listes du groupe désynchronisées en nombre d'éléments.
  const maxImages = await _tlEnsureCapacity(tl, imageItems.length);
  tl = tlState.tierlists.find(t => t.id === tl.id) || tl; // re-résoudre après l'await (cf. tlCopy/tlDelete)
  const root = _tlGroupRoot(tl);
  if (!root.images) root.images = [];
  if (root.images.length >= maxImages) {
    uiAlert(`Limite atteinte — maximum ${maxImages} éléments par groupe.`, 'Limite atteinte');
    return;
  }
  const now = new Date();
  const addedImgs = [];
  const promises = imageFiles.map(file => {
    if (!file) return Promise.resolve();
    const name = `capture_${now.getHours()}h${String(now.getMinutes()).padStart(2,'0')}`;
    return _tlCompressToBase64(file).then(src => {
      if (root.images.length >= maxImages) return;
      if (root.images.some(i => i.src === src)) return;
      const img = { id: uid(), src, name, updatedAt: Date.now() };
      _tlSrcCache[img.id] = src;
      _tlPushUndoOp({ tierlistId: tl.id, groupRootId: root.id, type: 'addImage', imgId: img.id });
      root.images.push(img);
      _tlGetGroupMembers(tl).forEach(member => {
        if (!member.unplaced.includes(img.id)) member.unplaced.push(img.id);
      });
      addedImgs.push(img);
    });
  });

  Promise.all(promises).then(() => {
    tlTouchFolderChain(_tlEffectiveFolderId(tl));
    tlSave(root.id); tlRender(); tlUpdateUndoBtn();
    _tlNameNewImgsSequentially(tl, addedImgs);
  }).catch(e => console.warn('TL paste error:', e));
});

// Ouvre la modal de nom pour chaque image collée, l'une après l'autre.
function _tlNameNewImgsSequentially(tl, imgs) {
  if (imgs.length === 0) return;
  const [first, ...rest] = imgs;
  tlOpenNameNewImg(tl, first, () => _tlNameNewImgsSequentially(tl, rest));
}

// ══════════════════════════════════════════════════════════════════════════════
// Initialisation Firebase temps réel
// ══════════════════════════════════════════════════════════════════════════════

// ── Bingo ─────────────────────────────────────────────────────────────────────
// Normalise un dossier "léger" (valeurs par défaut) reçu de l'index — jamais g.grid (le tableau de
// cellules), qui n'existe que dans le contenu lourd fusionné par _bingoMergeDataIntoState.
function _bingoNormalizeFolderShallow(f) {
  if (!f.elements)           f.elements           = [];
  if (!f.archivedElementIds) f.archivedElementIds = [];
  if (!f.persistentCheckedIds) f.persistentCheckedIds = [];
  if (!f.folders)            f.folders            = [];
  if (!f.grids)              f.grids              = [];
  if (f.locked === undefined) f.locked            = false;
  // Backfill pour un index écrit par une version antérieure au champ type (idempotent — jamais
  // écrasé s'il existe déjà, cf _bingoBackfillFolderTypes/migrateState).
  if (!f.type) f.type = f.grids.length > 0 ? 'bingo' : 'folder';
  f.grids.forEach(g => {
    if (g.archived === undefined) g.archived = false;
    if (g.hidden   === undefined) g.hidden   = false;
    if (g.title    === undefined) g.title    = '';
    if (g.locked   === undefined) g.locked   = false;
  });
  f.folders.forEach(_bingoNormalizeFolderShallow);
}

// Résout et souscrit en .on('value') PERMANENT à chaque bingo/data/<id> du périmètre actif (édition
// collaborative temps réel) — plusieurs dossiers à la fois possible (contrairement à Tier List, un seul
// groupe actif), d'où un Set plutôt qu'un simple id. Désabonne tout dossier sorti du périmètre précédent.
let _bingoActiveSeasonSub = new Set();
const _bingoActiveSeasonHandlers = new Map(); // folderId -> handler (pour .off())

// Empreinte du contenu lourd d'un dossier SANS ce que change un cochage (champs `checked`,
// persistentCheckedIds) : deux états qui ne diffèrent que par des coches ont la même empreinte.
// Clés triées, et null/undefined/[] ignorés : Firebase supprime les null et les tableaux vides alors
// que l'état local les garde (case vide locale {elementId:null, color:null} = {} relue de Firebase).
// Au moindre doute (forme inattendue), les empreintes diffèrent → rendu complet, jamais l'inverse.
function _bingoStructureKey(f) {
  return _bingoCanonKey({ elements: f.elements, archivedElementIds: f.archivedElementIds, grids: f.grids, activeGridId: f.activeGridId });
}

// Mise en forme canonique utilisée par _bingoStructureKey (mêmes règles), applicable à n'importe
// quelle valeur — ex. les cases d'une seule grille.
function _bingoCanonKey(v) {
  if (Array.isArray(v)) return '[' + v.map(_bingoCanonKey).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort()
      .filter(k => k !== 'checked' && k !== 'persistentCheckedIds' && v[k] !== null && v[k] !== undefined && !(Array.isArray(v[k]) && v[k].length === 0))
      .map(k => JSON.stringify(k) + ':' + _bingoCanonKey(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}

// Grilles SANS leurs cases (g.grid) + activeGridId : égale ⇔ aucune grille créée/supprimée/renommée/
// redimensionnée… — seuls des cases (contenu, coches) et/ou des éléments du panneau Cases ont pu changer.
function _bingoMetaKey(f) {
  return _bingoCanonKey({ activeGridId: f.activeGridId,
    grids: (f.grids || []).map(g => Object.assign({}, g, { grid: undefined })) });
}

// elementId -> suite des états cochés de ses cases (toutes grilles) + de l'élément lui-même : sert à
// trouver quelles cases un changement distant a cochées/décochées (structure identique garantie par
// _bingoStructureKey, donc même ordre de parcours des deux côtés).
function _bingoCheckSignature(f) {
  const sig = new Map();
  const add = (id, bit) => sig.set(id, (sig.get(id) || '') + bit);
  (f.grids || []).forEach(g => (g.grid || []).forEach(c => { if (c && c.elementId) add(c.elementId, c.checked ? '1' : '0'); }));
  (f.elements || []).forEach(e => { if (e && e.id) add(e.id, e.checked ? 'E' : 'e'); });
  return sig;
}

// Recopie les coches (cases + éléments) de la version fusionnée vers les objets d'avant la fusion,
// position par position (structure identique garantie par _bingoStructureKey).
function _bingoCopyChecks(fromGrids, fromElements, toGrids, toElements) {
  const copy = (to, from) => { if (from.checked !== undefined) to.checked = from.checked; else delete to.checked; };
  (toGrids || []).forEach((g, gi) => {
    const src = fromGrids[gi];
    (g.grid || []).forEach((c, ci) => { if (c && src && src.grid && src.grid[ci]) copy(c, src.grid[ci]); });
  });
  (toElements || []).forEach((e, ei) => { if (e && fromElements[ei]) copy(e, fromElements[ei]); });
}

// Équivalent, pour une coche reçue d'un autre utilisateur, de ce que fait le clic local sur une case
// (cf buildSingleGrid) : patch des cases et du panneau Cases + effets BINGO, sans reconstruire les
// grilles ni recalculer leur taille.
function _bingoPatchRemoteChecks(changedIds) {
  (changedIds.length ? changedIds : [null]).forEach(elementId => _patchCellsAfterCheck(elementId));
  changedIds.forEach(elementId => _patchElementsListAfterCheck(elementId));
  getVisibleGrids().forEach(gx => {
    triggerBingoEffectIfNew(gx.id, getBingoResult(gx.gridSize, gx.grid.slice(0, gx.gridSize * gx.gridSize)).lines.length);
  });
}

// Ce que la page Dossiers lit du contenu lourd d'un dossier (icône bingo/conteneur, présence dans
// "Bingos récents") — le reste (noms, dates, archivage) vient de l'index.
function _bingoFoldersRowKey(f) {
  if (!f) return '';
  return (_isFolderBingo(f) ? 'b' : 'c') + ((f.grids || []).some(g => !g.archived) ? '1' : '0');
}

function _bingoSetActiveSeasonSubscription(folderIds) {
  const nextIds = new Set((folderIds || []).filter(Boolean));
  // Désabonner les dossiers sortis du périmètre
  _bingoActiveSeasonSub.forEach(id => {
    if (!nextIds.has(id)) {
      const handler = _bingoActiveSeasonHandlers.get(id);
      if (handler) _dbBingoData.child(id).off('value', handler);
      _bingoActiveSeasonHandlers.delete(id);
    }
  });
  // Abonner les nouveaux dossiers du périmètre
  nextIds.forEach(id => {
    if (_bingoActiveSeasonSub.has(id)) return; // déjà abonné
    const handler = snapshot => {
      const rawVal = snapshot.val();
      // Écho de l'une de NOS propres écritures encore en vol (cas courant, un seul appareil sur le
      // dossier) : le serveur renvoie exactement ce qu'on a envoyé via _bingoSaveFolder (cf
      // _bingoInFlightPayloadJSON). Dans ce cas, l'état local est déjà strictement identique à ce
      // que confirme le serveur — inutile de re-fusionner et re-rendre toute la grille (renderGrid()
      // complet dans _applyPrefsAndRender()), ce qui annulait le gain du patch DOM ciblé posé sur le
      // clic d'une case (cf _patchCellsAfterCheck). On retire l'empreinte consommée du Set : plusieurs
      // échos peuvent arriver dans le désordre pour plusieurs écritures en vol (cocher 2 cases avant
      // que le premier aller-retour réseau revienne), chacun doit pouvoir matcher son propre envoi.
      // Si un AUTRE appareil a modifié le dossier entre-temps, le JSON reçu ne correspond à AUCUN de
      // nos envois en vol, donc on passe bien par le chemin normal (fusion + rendu complet) ci-dessous.
      const inFlight = _bingoInFlightPayloadJSON.get(id);
      const rawValJSON = JSON.stringify(rawVal);
      if (inFlight && inFlight.has(rawValJSON)) {
        inFlight.delete(rawValJSON);
        _bingoLastKnownPayloadJSON.set(id, rawValJSON);
        return;
      }
      // Écho qui confirme ce qu'on a DÉJÀ en mémoire pour ce dossier (pas une de nos écritures : cf
      // ci-dessus, plutôt une lecture qui arrive par un second chemin — ex. au chargement initial de
      // la page, _bingoEnsureSeasonLoaded() fait un .once() sur ce même dossier EN PLUS de ce .on()
      // permanent ici, les deux pouvant recevoir le même contenu et redéclencher chacun un rendu
      // complet coup sur coup : le badge "BINGO !" se recréait deux fois au chargement). Comparée à
      // l'empreinte du dernier état local connu (_bingoLastKnownPayloadJSON, tenue à jour par
      // _bingoSaveFolder et par cette fusion elle-même) plutôt que recalculée à chaque snapshot.
      if (_bingoLoadedFolders.has(id) && rawValJSON === _bingoLastKnownPayloadJSON.get(id)) {
        return;
      }
      _bingoRemoteUpdate = true;
      const before = new Set((findFolderById(state.folders, id)?.grids || []).filter(g => !g.archived).map(g => g.id));
      // Changement distant sur le bingo affiché : s'il ne porte QUE sur des coches, patch ciblé
      // (comme un clic local) au lieu du rendu complet. Empreinte prise AVANT la fusion, qui remplace
      // les objets grilles/cases/éléments.
      const fPrev = findFolderById(state.folders, id);
      const canPatch = !!(_prefsReady && id === _localActiveFolderId && _currentPage === 'bingo' && fPrev && _bingoLoadedFolders.has(id));
      const prevKey = canPatch ? _bingoStructureKey(fPrev) : null;
      const prevSig = canPatch ? _bingoCheckSignature(fPrev) : null;
      const prevMeta = canPatch ? _bingoMetaKey(fPrev) : null;
      const prevCells = canPatch ? new Map((fPrev.grids || []).map(g => [g.id, _bingoCanonKey(g.grid)])) : null;
      const prevElemKeys = canPatch ? new Map((fPrev.elements || []).map(e => [e.id, _bingoCanonKey(e)])) : null;
      const prevArchivedKey = canPatch ? _bingoCanonKey(fPrev.archivedElementIds || []) : null;
      const prevGrids = fPrev ? fPrev.grids : null;
      const prevElements = fPrev ? fPrev.elements : null;
      const prevFoldersRowKey = _bingoFoldersRowKey(fPrev);
      _bingoMergeDataIntoState(id, rawVal);
      const f = findFolderById(state.folders, id);
      _bingoLoadedFolders.add(id);
      let patchedIds = null;
      let rebuiltGridIds = null;
      let elementsChanged = false;
      if (canPatch && f === fPrev && _bingoStructureKey(f) === prevKey) {
        const nextSig = _bingoCheckSignature(f);
        patchedIds = [...nextSig.keys()].filter(k => nextSig.get(k) !== prevSig.get(k));
        // Les cases affichées gardent dans leurs handlers (clic, clic droit) une référence aux objets
        // case d'AVANT la fusion : on y recopie les nouvelles coches et on les remet dans l'état,
        // sinon le prochain clic lirait une coche périmée (cocher au lieu de décocher).
        _bingoCopyChecks(f.grids, f.elements, prevGrids, prevElements);
        f.grids = prevGrids;
        f.elements = prevElements;
      } else if (canPatch && f === fPrev && _bingoMetaKey(f) === prevMeta) {
        // Grilles intactes, seuls des cases et/ou des éléments ont changé (cases vidées/générées,
        // éléments renommés/archivés/supprimés/ajoutés par un autre) : ne reconstruire que les grilles
        // dont une case a changé ou affiche un élément modifié (cf _bingoRebuildGridCells). Grilles
        // intactes : objets d'avant la fusion (capturés par les handlers affichés) avec les nouvelles
        // coches ; grilles reconstruites : nouveaux objets, leurs cases recevront des handlers frais.
        const nextSig = _bingoCheckSignature(f);
        patchedIds = [...new Set([...nextSig.keys(), ...prevSig.keys()])].filter(k => nextSig.get(k) !== prevSig.get(k));
        const nextElemKeys = new Map((f.elements || []).map(e => [e.id, _bingoCanonKey(e)]));
        const changedEls = new Set([...prevElemKeys.keys(), ...nextElemKeys.keys()].filter(k => prevElemKeys.get(k) !== nextElemKeys.get(k)));
        elementsChanged = changedEls.size > 0 || _bingoCanonKey(f.archivedElementIds || []) !== prevArchivedKey;
        rebuiltGridIds = (f.grids || []).filter(g => _bingoCanonKey(g.grid) !== prevCells.get(g.id)
          || (g.grid || []).slice(0, g.gridSize * g.gridSize).some(c => c && changedEls.has(c.elementId))).map(g => g.id);
        const rebuilt = new Set(rebuiltGridIds);
        f.grids = f.grids.map((g, gi) => {
          if (rebuilt.has(g.id)) return g;
          _bingoCopyChecks([g], [], [prevGrids[gi]], []); // même ordre garanti par _bingoMetaKey
          return prevGrids[gi];
        });
        // Éléments inchangés (hors coches) : objets d'avant la fusion. Sinon les nouveaux sont gardés
        // et le panneau Cases est redessiné (les cases affichées relisent s.elements au clic).
        if (!elementsChanged) {
          _bingoCopyChecks([], f.elements, [], prevElements);
          f.elements = prevElements;
        }
      }
      _bingoLastKnownPayloadJSON.set(id, rawValJSON);
      // Nouvelles grilles apparues (créées par un autre utilisateur) dans le dossier actif : les
      // ajouter à la sélection locale — même comportement que l'ancien listener unique.
      if (f && _localActiveFolderId === id) {
        const brandNew = (f.grids || []).filter(g => !g.archived && !before.has(g.id));
        if (brandNew.length > 0) {
          const combined = [..._selectedGridIds, ...brandNew.map(g => g.id)];
          if (combined.length !== _selectedGridIds.length) {
            _selectedGridIds = combined;
            saveLocalSelectedGrids(_selectedGridIds);
          }
        }
      }
      _bingoRemoteUpdate = false;
      // _applyPrefsAndRender() se termine par un renderGrid() COMPLET inconditionnel (cf sa propre
      // définition) dès qu'on est sur la page Bingo — peu importe quel dossier a déclenché l'appel.
      // Cette souscription couvre TOUS les dossiers-épisodes d'une saison (pour la fonctionnalité
      // NEW/Stats, cf _bingoUpdateActiveSeasonSubscription), pas seulement le dossier affiché : au
      // chargement d'une saison de 9 épisodes, les 9 premiers snapshots Firebase (un par dossier,
      // parfaitement normaux) déclenchaient chacun un renderGrid() complet de la grille AFFICHÉE,
      // même pour les 8 épisodes qui ne sont pas celui à l'écran — le badge "BINGO !" du dossier
      // affiché était donc recréé (et son animation rejouée) jusqu'à 9 fois sans aucun rapport avec
      // une action de l'utilisateur. Ne re-rendre que si ce snapshot concerne le dossier actif :
      // les autres dossiers restent fusionnés en mémoire (ligne _bingoMergeDataIntoState ci-dessus,
      // toujours faite) pour que NEW/Stats reste à jour, sans jamais toucher l'affichage courant.
      // Seulement sur la page Bingo : ailleurs rien d'affiché ne dépend de ce contenu (_switchPage
      // refait le rendu Bingo en y arrivant), et la page Dossiers est rafraîchie juste en dessous.
      if (rebuiltGridIds) {
        if (elementsChanged) renderElements();
        if (_bingoRebuildGridCells(rebuiltGridIds)) _bingoPatchRemoteChecks(patchedIds);
        else _applyPrefsAndRender();
      } else if (patchedIds) _bingoPatchRemoteChecks(patchedIds);
      else if (_prefsReady && id === _localActiveFolderId && _currentPage === 'bingo') _applyPrefsAndRender();
      // Page Dossiers : n'affiche rien du contenu des cases (coches…) — la redessiner seulement si ce
      // snapshot change ce qu'elle lit de ce dossier (cf _bingoFoldersRowKey).
      if (_currentPage === 'folders' && typeof _renderFoldersPage === 'function'
          && _bingoFoldersRowKey(findFolderById(state.folders, id)) !== prevFoldersRowKey) _renderFoldersPage();
    };
    _dbBingoData.child(id).on('value', handler);
    _bingoActiveSeasonHandlers.set(id, handler);
  });
  _bingoActiveSeasonSub = nextIds;
}

// Calcule et applique le périmètre de souscription active : la "saison" du dossier bingo actuellement
// actif (même périmètre que _bingoEnsureSeasonLoaded, cf plan §4).
function _bingoUpdateActiveSeasonSubscription() {
  _bingoUpdateSuggestionsSubscription(); // même déclencheur : changement de bingo actif / d'arbre
  const folder = activeFolder();
  if (!folder) { _bingoSetActiveSeasonSubscription([]); return; }
  const scope = _findStatsScopeFolder(folder);
  const ids = scope ? _collectEpisodeFolders(scope).map(f => f.id) : [];
  if (_isFolderBingo(folder)) ids.push(folder.id);
  if (scope && _isFolderBingo(scope)) ids.push(scope.id);
  _bingoSetActiveSeasonSubscription(ids);
}

// Séquence au démarrage : .once('value') sur `bingo/index` SEUL (léger, jamais bingo/data) → s'il
// existe déjà, déjà migré/scindé, on saute direct aux listeners définitifs (cas normal à CHAQUE
// démarrage une fois la restructuration faite — pas besoin de retélécharger tout bingo/data rien que
// pour vérifier une migration qui n'aura pas lieu). S'il n'existe PAS (signal fiable : "pas encore
// scindé", quel que soit le format sous-jacent — v1 elements+grids, v2/v3 themes, ou même déjà v4
// folders pas encore scindé), alors seulement lire la racine `bingo` en entier pour migrer
// (migrateState v1→v4, INTACT — gère tous ces formats et est idempotent sur un format déjà v4) puis
// scinder en index/data/<id>/trash et écrire les trois → puis EFFACER les anciennes clés racine
// (folders/themes/elements/grids/elementPresets/trash au niveau de `bingo` lui-même) pour qu'un
// rechargement ultérieur ne les revoie plus jamais → puis basculer sur les listeners définitifs.
// Jamais de .on() permanent sur la racine elle-même après cette séquence (cf plan §5, point de
// vigilance : plus personne ne doit lire _dbBingo ensuite, sauf ce cas de migration ponctuel).
// ATTENTION : ne PAS gater l'appel de migration derrière `raw.folders` — un vrai vieux format
// v1/v2/v3 n'a jamais cette clé (v1 = elements+grids, v2/v3 = themes) ; un tel gate laisserait ces
// utilisateurs bloqués sans migration (bug corrigé : la condition ne testait par erreur que le cas
// "déjà v4, pas scindé").
// ATTENTION #2 : sans le nettoyage des anciennes clés racine après écriture, `raw` contiendrait pour
// toujours l'ancien format en plus du nouveau (bingo/index coexistant avec bingo/folders ou
// bingo/themes) — un rechargement relirait cet ancien snapshot et écraserait silencieusement toute
// modification faite depuis (bug constaté en test : un renommage disparaissait au reload suivant).
_dbBingoIndex.once('value').then(indexSnapshot => {
  if (indexSnapshot.val()) return Promise.resolve(); // déjà scindé — rien à migrer, lecture légère suffit
  return _dbBingo.once('value').then(snapshot => {
    const raw = snapshot.val();
    if (raw && !raw.index) {
      const migrated = migrateState(raw); // v1→v4 inchangé
      const oldState = migrated || initState();
      if (!oldState.folders) oldState.folders = [];
      const index = { folders: oldState.folders.map(_bingoIndexFolder), currentEventFolderId: oldState.currentEventFolderId || null, currentEventTierlistId: oldState.currentEventTierlistId || null, elementPresets: oldState.elementPresets || [] };
      const data = {};
      _collectAllBingoFolderIds(oldState.folders).forEach(id => {
        const f = findFolderById(oldState.folders, id);
        data[id] = { elements: f.elements || [], archivedElementIds: f.archivedElementIds || [], persistentCheckedIds: f.persistentCheckedIds || [], grids: f.grids || [], activeGridId: f.activeGridId || null };
      });
      const writes = [
        ...Object.keys(data).map(folderId => _dbBingoData.child(folderId).set(sanitizeForFirebase(data[folderId]))),
        _dbBingoIndex.set(sanitizeForFirebase(index)),   // DATA AVANT INDEX (cf plan §5)
        _dbBingoTrash.set(sanitizeForFirebase(oldState.trash || [])),
        // Effacer les anciennes clés racine (jamais data/index/trash, déjà réécrits ci-dessus avec le
        // bon contenu) : sinon elles polluent `raw` indéfiniment et redéclenchent cette migration à
        // chaque démarrage, écrasant toute modification faite depuis avec le vieux snapshot figé.
        ...Object.keys(raw).filter(k => k !== 'index' && k !== 'data' && k !== 'trash' && k !== 'suggestions').map(k => _dbBingo.child(k).set(null)),
      ];
      return Promise.all(writes).catch(e => console.warn('Bingo migration write error:', e));
    }
    return Promise.resolve(); // raw===null (base vide)
  });
}).catch(e => console.warn('Bingo migration read error:', e)).then(_bingoStartListeners);

function _bingoStartListeners() {
  _dbBingoIndex.on('value', snapshot => {
    _bingoRemoteUpdate = true;
    _firebaseReady = true;
    const rawIndex = snapshot.val() || {};
    // Préserve le contenu lourd déjà fusionné (elements/grids complets) des dossiers déjà chargés —
    // un nouveau snapshot d'index ne réinitialise que les métas légères (même principe que Tier List).
    const heavyById = new Map();
    (function collect(folders) { (folders || []).forEach(f => { heavyById.set(f.id, f); collect(f.folders); }); })(state.folders);
    function _mergeLight(meta) {
      const prev = heavyById.get(meta.id);
      const merged = prev ? Object.assign({}, prev, {
        name: meta.name, archived: meta.archived, locked: meta.locked, numbering: meta.numbering,
        createdAt: meta.createdAt, updatedAt: meta.updatedAt, children: meta.children,
      }) : Object.assign({}, meta);
      // grids : si le dossier est déjà chargé en lourd, ne pas écraser son grid[] complet — seulement
      // resynchroniser archived/hidden/title/locked par grille depuis l'index (source de vérité pour
      // ces flags, cf archiveFolder qui n'écrit que l'index). Sinon, prendre les grilles allégées telles quelles.
      if (prev && _bingoLoadedFolders.has(meta.id)) {
        const metaById = new Map((meta.grids || []).map(g => [g.id, g]));
        merged.grids = (prev.grids || []).map(g => {
          const m = metaById.get(g.id);
          return m ? Object.assign({}, g, { archived: m.archived, hidden: m.hidden, title: m.title, locked: m.locked, name: m.name }) : g;
        });
      } else {
        merged.grids = meta.grids || [];
      }
      merged.folders = (meta.folders || []).map(_mergeLight);
      if (!prev || !_bingoLoadedFolders.has(meta.id)) {
        // Pas encore chargé en lourd : elements/archivedElementIds/persistentCheckedIds restent ceux de
        // l'index (vides pour un dossier-bingo tant que non chargé ; réels pour un vieux dossier conteneur).
        merged.elements = meta.elements || (prev ? prev.elements : []) || [];
        merged.archivedElementIds = meta.archivedElementIds || (prev ? prev.archivedElementIds : []) || [];
        merged.persistentCheckedIds = meta.persistentCheckedIds || (prev ? prev.persistentCheckedIds : []) || [];
      }
      return merged;
    }
    state.folders = (rawIndex.folders || []).map(_mergeLight);
    state.currentEventFolderId = rawIndex.currentEventFolderId !== undefined ? rawIndex.currentEventFolderId : null;
    state.currentEventTierlistId = rawIndex.currentEventTierlistId !== undefined ? rawIndex.currentEventTierlistId : null;
    state.elementPresets = Array.isArray(rawIndex.elementPresets) ? rawIndex.elementPresets : [];
    state.elementPresetFolders = Array.isArray(rawIndex.elementPresetFolders) ? rawIndex.elementPresetFolders : [];
    if (!state.trash) state.trash = [];
    state.folders.forEach(_bingoNormalizeFolderShallow);
    // Archivage automatique des dossiers sans élément non archivé : réparation persistée plus bas
    // (après _bingoRemoteUpdate = false), sinon elle se referait à chaque chargement.
    const autoArchived = _bingoAutoArchiveFolders();

    // Contenu lourd (grilles/éléments) chargé seulement si la page Bingo est affichée — sinon laissé à
    // la charge de _bingoLoadActivePageContent(), déclenché quand l'utilisateur navigue vers Bingo (cf _switchPage).
    const pending = [];
    if (_currentPage === 'bingo') {
      _bingoUpdateActiveSeasonSubscription();
      const activeF = activeFolder();
      if (activeF) pending.push(_bingoEnsureSeasonLoaded(activeF.id));
    }
    // _bingoRemoteUpdate protège seulement la section SYNCHRONE ci-dessus (celle qui pourrait, via
    // _mergeLight, redéclencher un _bingoSave*() de façon synchrone dans certains environnements —
    // ex. shim de test où .set() ré-invoque le listener avant de rendre la main) — il est remis à
    // false AVANT le chargement async de la saison (_bingoEnsureSeasonLoaded), exactement comme
    // l'équivalent Tier List (_dbTierlistIndex.on, cf commentaire sur _tlRemoteUpdate juste avant son
    // propre Promise.all). Testé et confirmé indispensable : le garder levé pendant toute la chaîne
    // async bloque à tort les _bingoSave()/_bingoSaveIndex() d'un appelant qui enchaînerait une autre
    // action juste après (ex. createFolder() appelle _bingoSaveIndex() en fin de fonction — si ce
    // .set() ré-entre ce listener synchrone puis qu'une action suivante tente d'écrire pendant que
    // pending est encore en vol, l'écriture serait silencieusement avalée).
    // _bingoEnsureSeasonLoaded reste néanmoins strictement en lecture seule (cf plan §2) : la fenêtre
    // async restante n'autorise aucune écriture erronée de CE listener lui-même, seulement celles
    // d'appelants extérieurs, qui doivent rester possibles.
    _bingoRemoteUpdate = false;
    if (autoArchived) _bingoSaveIndex();
    Promise.all(pending).catch(() => {}).then(() => {
      if (_prefsReady) {
        _applyPrefsAndRender({ fromIndex: true });
      } else if (!currentUser) {
        // Pas encore connecté : render par défaut sans prefs
        renderThemesList();
        renderSubthemesList();
        renderElements();
        renderGridsList();
        renderGrid();
        setTimeout(setBingoReadyForEffect, 0);
      }
      // Page Dossiers déjà affichée avant l'arrivée de cet index (ex. clic sur "Dossiers" pendant que
      // l'index bingo était encore en vol) : re-rendre pour ne pas laisser le panneau figé sur son
      // premier rendu incomplet. Seulement sans prefs : sinon _applyPrefsAndRender() vient de le faire.
      if (_currentPage === 'folders' && !_prefsReady && typeof _renderFoldersPage === 'function') _renderFoldersPage();
    });
  });

  // Corbeille chargée à la demande uniquement (cf _bingoEnsureTrashLoaded) — plus de listener
  // permanent ici, pour ne pas tirer bingo/trash au démarrage si la corbeille reste vide/inutilisée.
}

// ── Tier List ─────────────────────────────────────────────────────────────────
// Groupe actif (édition en cours, ou mode comparaison — les deux partagent la même souscription
// puisqu'un mode comparaison ne compare que des tierlists d'un même groupe) : seul noeud
// tierlist/data/<groupRootId> maintenu en `.on('value', ...)` permanent, pour l'édition
// collaborative en temps réel. Tout autre groupe chargé (points chauds) l'est via `.once()`
// (_tlEnsureGroupLoaded), sans souscription permanente.
let _tlActiveGroupSub = null;
let _tlActiveGroupSubHandler = null;

// ── Patch ciblé d'un changement distant (Tier List) ──
// Mémorise, AVANT la fusion d'un snapshot distant, ce qu'affiche la liste active de ce groupe. null =
// cas non couvert (autre page, comparaison) → rendu complet. Une modif d'une AUTRE liste du groupe ne
// change rien ici (seuls images partagées, élément encadré et zones de la liste affichée comptent) :
// aucun rendu, chacun travaille sur sa liste sans être dérangé (renommage en cours compris).
function _tlCaptureForRemotePatch(groupRootId) {
  if (_currentPage !== 'tierlist' || document.body.classList.contains('compare-tierlist-mode')) return null;
  const tl = tlActiveTierlist();
  if (!tl || tl.archived || _tlGroupRoot(tl).id !== groupRootId) return null;
  const root = _tlGroupRoot(tl);
  if (_tlLoadedGroups.get(groupRootId) !== 'loaded') return null;
  return {
    tl, root,
    tiers: tl.tiers,
    images: root.images,
    tierMeta: _tlTierMetaKey(tl.tiers),
    zoneItems: _tlZoneItemsMap(tl),
    highlight: root.toPlaceImgId || null,
  };
}

// true si un renommage (tier ou élément) est en cours dans l'éditeur : un rendu le détruirait (perte
// du focus et du texte tapé). Sa validation/annulation refait toujours un tlRender() complet, qui
// rattrape alors tout changement distant reçu entre-temps.
function _tlEditingInline() {
  const a = document.activeElement;
  return !!(a && a.matches && a.matches('.tl-tier-label-input, .tl-img-label-input, .tl-slideshow-name-input') && tlEditor.contains(a));
}

// Tiers sans leurs items (id/label/couleur…), clés triées : identique ⇔ seuls des placements ont pu changer.
function _tlTierMetaKey(tiers) {
  return JSON.stringify((tiers || []).map(t => Object.keys(t).filter(k => k !== 'items').sort().map(k => [k, t[k]])));
}

// zoneId ('__unplaced__' ou id du tier) -> JSON de ses items.
function _tlZoneItemsMap(tl) {
  const m = new Map([['__unplaced__', JSON.stringify(tl.unplaced || [])]]);
  (tl.tiers || []).forEach(t => m.set(t.id, JSON.stringify(t.items || [])));
  return m;
}

// Après la fusion : si seuls des placements (ou l'élément encadré) ont changé (images, tiers
// identiques), remet les objets tiers/images d'AVANT la fusion — les handlers des lignes de tiers et
// des cartes affichées les ont capturés (ex. renommer un tier écrit tier.label sur l'objet capturé) —
// avec les nouveaux placements, et retourne les zones à reconstruire ([] = rien de visible n'a changé).
// null = rendu complet.
function _tlRestoreForRemotePatch(ctx) {
  const { tl, root } = ctx;
  if (tlActiveTierlist() !== tl || _tlGroupRoot(tl) !== root) return null;
  if (_tlTierMetaKey(tl.tiers) !== ctx.tierMeta) return null;
  const imgs = root.images || [];
  if (imgs.length !== ctx.images.length || imgs.some((img, i) => !_tlSameImage(img, ctx.images[i]))) return null;
  const nextItems = _tlZoneItemsMap(tl);
  const changed = [...nextItems.keys()].filter(z => nextItems.get(z) !== ctx.zoneItems.get(z));
  ctx.tiers.forEach((t, i) => { t.items = tl.tiers[i].items; });
  tl.tiers = ctx.tiers;
  root.images = ctx.images;
  return changed;
}
function _tlSetActiveGroupSubscription(groupRootId) {
  if (_tlActiveGroupSub && _tlActiveGroupSub !== groupRootId) {
    _dbTierlistData.child(_tlActiveGroupSub).off('value', _tlActiveGroupSubHandler);
  }
  if (!groupRootId || _tlActiveGroupSub === groupRootId) { _tlActiveGroupSub = groupRootId; return; }
  _tlActiveGroupSub = groupRootId;
  _tlActiveGroupSubHandler = snapshot => {
    // Écho synchrone de notre propre tlSaveGroup() (cf _tlLocalGroupWrite) : l'état local est déjà
    // exactement ce qui vient d'être écrit, et l'action appelante fait elle-même son rendu.
    if (_tlLocalGroupWrite === groupRootId) return;
    _tlRemoteUpdate = true;
    const patchCtx = _tlCaptureForRemotePatch(groupRootId); // AVANT la fusion, qui remplace les objets
    const needsSave = _tlMergeGroupDataIntoState(groupRootId, snapshot.val());
    _tlLoadedGroups.set(groupRootId, 'loaded');
    const patchZones = (patchCtx && !needsSave) ? _tlRestoreForRemotePatch(patchCtx) : null;
    // Resynchronise le cache de diff (tlSaveGroup) sur l'état réellement présent côté Firebase
    // (snapshot reçu), pour que la prochaine sauvegarde locale calcule son delta par rapport à
    // l'état serveur à jour plutôt qu'à un cache devenu obsolète (voir commentaire sur
    // _tlLastGroupSnapshot) — sinon la prochaine écriture locale réenverrait des branches qui
    // n'ont en fait pas changé depuis ce snapshot distant.
    const groupSnap = _tlGroupPayloadSnapshot(sanitizeForFirebase(_tlBuildGroupPayload(groupRootId)));
    if (needsSave) {
      // Réparation faite en mémoire (dédup/migration d'images…) : tlSaveGroup() écrit les images
      // position par position, le cache doit donc refléter les positions RÉELLEMENT présentes côté
      // Firebase, pas le tableau réparé — sinon une image serait écrite au mauvais indice. Tableau
      // illisible (troué, relu comme un objet) → null = réécriture complète du tableau.
      const rawImages = snapshot.child('images').val();
      groupSnap.images = rawImages === null ? []
        : Array.isArray(rawImages) ? rawImages.map(img => (img && typeof img === 'object') ? { ...img } : img)
        : null;
    }
    _tlLastGroupSnapshot.set(groupRootId, groupSnap);
    if (_tlEditingInline()) {
      // Renommage en cours : ne rien toucher, sa validation refera le rendu complet (cf _tlEditingInline).
    } else if (patchZones) {
      // Seuls des placements de la liste affichée ont changé : ne reconstruire que ces zones (même
      // patch que le glisser-déposer local), rendu complet si l'une d'elles n'est pas patchable.
      // [] = rien de la liste affichée n'a changé (ex. modif d'une autre liste du groupe) : aucun rendu.
      const tl = tlActiveTierlist();
      if (!patchZones.every(z => _tlPatchImageMove(tl, z, z))) tlRender();
      else if ((_tlGroupRoot(tl).toPlaceImgId || null) !== patchCtx.highlight) _tlRefreshHighlight(tl);
      else if (_tlSlideshowTlId === tl.id && patchZones.length) _tlRenderSlideshow(tl);
    } else {
      _tlRenderIfVisible();
    }
    _tlRemoteUpdate = false;
    // Une autre liste du groupe a pu placer l'élément encadré : cadre blanc ↔ vert, sans rendu.
    const activeTl = tlActiveTierlist();
    if (activeTl) _tlUpdateHighlightDone(activeTl);
    // cf. commentaire équivalent dans _tlEnsureGroupLoaded : persiste les réparations auto.
    if (needsSave) tlSaveGroup(groupRootId);
  };
  _dbTierlistData.child(groupRootId).on('value', _tlActiveGroupSubHandler);
}

// Résout et souscrit au(x) groupe(s) qui doivent rester "actifs" à cet instant : la tierlist
// sélectionnée par l'utilisateur, ou — en mode comparaison — le groupe commun des tierlists comparées.
function _tlUpdateActiveGroupSubscription() {
  if (_compareTierlistIds.length >= 2) {
    const first = tlState.tierlists.find(t => t.id === _compareTierlistIds[0]);
    if (first) { _tlSetActiveGroupSubscription(_tlGroupRoot(first).id); return; }
  }
  const tl = tlState.tierlists.find(t => t.id === _tlLocalActiveTierlistId);
  _tlSetActiveGroupSubscription(tl ? _tlGroupRoot(tl).id : null);
}

function _tlSelectInitialTierlistIfNeeded() {
  // Valider que la tierlist active de cet utilisateur existe encore.
  // Attendre que les prefs soient chargées avant toute sélection automatique.
  if (!_prefsReady) return;
  if (!_tlLocalNoSelection && _tlLocalActiveTierlistId) {
    const still = tlState.tierlists.find(t => t.id === _tlLocalActiveTierlistId && !t.archived);
    if (!still) {
      const first = tlState.tierlists.find(t => !t.archived);
      _tlLocalActiveTierlistId = first ? first.id : null;
      if (_tlLocalActiveTierlistId) saveUserPrefs({ tlActiveTierlistId: _tlLocalActiveTierlistId });
    }
  } else if (!_tlLocalNoSelection && !_tlLocalActiveTierlistId) {
    // Première connexion / première fois : sélectionner la première tierlist dispo
    const first = tlState.tierlists.find(t => !t.archived);
    if (first) {
      _tlLocalActiveTierlistId = first.id;
      saveUserPrefs({ tlActiveTierlistId: first.id, tlNoSelection: false });
    }
  }
}

// Séquence au démarrage : .once('value') sur `tierlist/index` SEUL (léger, jamais tierlist/data qui
// porte les images) → s'il existe déjà, déjà scindé, on saute direct aux listeners définitifs (cas
// normal à CHAQUE démarrage une fois la restructuration faite — pas besoin de retélécharger toutes
// les images rien que pour vérifier une migration qui n'aura pas lieu). S'il n'existe pas, lire la
// racine `tierlist` en entier pour détecter l'ancien format et migrer : écrire index/data/<id>
// (trash laissée telle quelle, déjà au bon endroit) → puis basculer sur les listeners définitifs
// (index/trash permanents + groupe actif à la demande). Jamais de .on() permanent sur la racine
// elle-même après cette séquence.
_dbTierlistIndex.once('value').then(indexSnapshot => {
  if (indexSnapshot.val()) return Promise.resolve(); // déjà scindé — rien à migrer, lecture légère suffit
  return _dbTierlist.once('value').then(snapshot => {
    const migrated = _tlMigrateOldFormat(snapshot.val());
    if (!migrated) return Promise.resolve();
    const writes = [_dbTierlistIndex.set(sanitizeForFirebase(migrated.index))];
    Object.keys(migrated.data).forEach(groupRootId => {
      writes.push(_dbTierlistData.child(groupRootId).set(sanitizeForFirebase(migrated.data[groupRootId])));
    });
    return Promise.all(writes).catch(e => console.warn('TL migration write error:', e));
  });
}).catch(e => console.warn('TL migration read error:', e)).then(_tlStartTierlistListeners);

function _tlStartTierlistListeners() {
  _dbTierlistIndex.on('value', snapshot => {
    // _tlRemoteUpdate protège seulement la section SYNCHRONE ci-dessous (celle qui pourrait, via
    // tlRender()/sélection auto, redéclencher un tlSave()) — elle est remise à false avant tout
    // travail asynchrone (chargement de groupe) : un .set() local redéclenche ce listener de façon
    // synchrone dans certains environnements (ex. shim de test), et laisser le flag levé pendant
    // toute une chaîne de Promises bloquerait à tort les tlSaveGroup()/tlSaveTrash() de l'appelant
    // d'origine (ex. tlDelete) qui s'exécutent juste après dans la même fonction.
    _tlRemoteUpdate = true;
    _tlIndexReady = true;
    const viewKeyBefore = _tlEditorViewKey();
    const rawIndex = _tlNormalizeIndex(snapshot.val());
    // Préserve les champs lourds déjà fusionnés (tiers/unplaced/images) des groupes déjà chargés —
    // un nouveau snapshot d'index ne réinitialise que les métas légères, jamais le contenu lourd.
    // Mise à jour SUR PLACE (même objet) : les handlers de la liste affichée, qui n'est plus forcément
    // redessinée (cf fin de ce listener), gardent ainsi l'objet tierlist vivant.
    const heavyById = new Map(tlState.tierlists.map(t => [t.id, t]));
    tlState.tierlists = rawIndex.tierlists.map(meta => {
      const prev = heavyById.get(meta.id);
      return prev ? Object.assign(prev, meta) : Object.assign({ tiers: [], unplaced: [], images: [] }, meta);
    });
    tlState.folders = rawIndex.folders;
    tlState.tierPresets = rawIndex.tierPresets;
    tlState.tierPresetsSeeded = rawIndex.tierPresetsSeeded;
    if (!tlState.trash) tlState.trash = [];
    // Archivage automatique des dossiers sans élément non archivé : réparation persistée plus bas
    // (après _tlRemoteUpdate = false), sinon elle se referait à chaque chargement.
    const tlAutoArchived = _tlAutoArchiveFolders();

    _tlSelectInitialTierlistIfNeeded();
    const pending = [];
    // Contenu lourd (images/tiers) chargé seulement si la page Tier List est affichée, ou si un lien
    // direct la nécessite hors page (comparaison) — sinon laissé à la charge de
    // _tlLoadActivePageContent(), déclenché quand l'utilisateur navigue vers Tier List (cf _switchPage).
    if (_currentPage === 'tierlist' || _compareTierlistIds.length >= 2) {
      _tlUpdateActiveGroupSubscription();
      const activeTl = tlState.tierlists.find(t => t.id === _tlLocalActiveTierlistId);
      if (activeTl) pending.push(_tlEnsureGroupLoaded(_tlGroupRoot(activeTl).id));
      if (_compareTierlistIds.length >= 2) pending.push(_tlEnsureGroupsLoaded(_compareTierlistIds.map(id => {
        const t = tlState.tierlists.find(x => x.id === id);
        return t ? _tlGroupRoot(t).id : null;
      })));
    }
    _tlRemoteUpdate = false;
    if (tlAutoArchived) tlSaveIndex();
    Promise.all(pending).catch(() => {}).then(() => {
      _applyCompareTierlistModeIfNeeded();
      // Presque toute action d'un autre utilisateur réécrit l'index (date de modif du dossier) : si
      // rien de ce qu'affiche l'éditeur n'a changé, ne rafraîchir que les boutons (chemin, liste…),
      // jamais les tiers/non-placés — sinon un renommage en cours était perdu. Renommage en cours :
      // aucun rendu (sa validation le refera).
      if (viewKeyBefore !== null && _tlEditorViewKey() === viewKeyBefore) _tlRenderChromeOnly();
      else if (!_tlEditingInline()) _tlRenderIfVisible();
      _openCurrentEventAtStartupIfNeeded();
      // Page Dossiers déjà affichée avant l'arrivée de cet index (ex. clic sur "Dossiers" pendant que
      // l'index tierlist était encore en vol) : re-rendre pour ne pas laisser "Templates récents" figé
      // sur son premier rendu incomplet (cf _tlRenderRecentFolderPaths).
      if (_currentPage === 'folders' && typeof _renderFoldersPage === 'function') _renderFoldersPage();
    });
  });

  // Corbeille chargée à la demande uniquement (cf _tlEnsureTrashLoaded) — plus de listener permanent
  // ici, pour ne pas tirer tierlist/trash au démarrage si la corbeille reste vide/inutilisée.
}

// ══════════════════════════════════════════════════════════════════════════════
// PAGE D'ACCUEIL (page Dossiers)
// ══════════════════════════════════════════════════════════════════════════════

// Va sur la page Bingo et active un dossier donné (racine ou sous-dossier), en positionnant la
// navigation du panneau Dossiers sur son dossier parent — utilisée pour "rejoindre" un dossier
// après sa création via "+ Bingo" (_homeNewGridAfterFolder) et par les liens "Récents" du panneau.
async function _homeGoToBingoFolder(folderId) {
  window._switchPage('bingo', true); // chargement + rendu faits ci-dessous (un seul rendu)
  const ancestors = getFolderPath(state.folders, folderId).slice(0, -1);
  _foldersNavFolderId = ancestors.length ? ancestors[ancestors.length - 1].id : null;
  if (_localActiveFolderId !== folderId) {
    // await : sans lui, un dossier jamais ouvert cette session resterait allégé (métadonnées
    // d'index seules) au moment du rendu qui suit.
    await switchFolder(folderId);
  } else {
    // Dossier déjà actif localement (ex. déjà ouvert avant de "rejoindre" depuis l'accueil) :
    // switchFolder() ne serait pas appelée, donc la sélection de grilles resterait bloquée sur
    // son état précédent au lieu de repasser à "toutes les grilles non archivées" comme pour un
    // vrai premier accès au dossier.
    _selectedGridIds = (findFolderById(state.folders, folderId)?.grids || []).filter(g => !g.archived).map(g => g.id);
    saveLocalSelectedGrids(_selectedGridIds);
    // Charge le contenu s'il ne l'est pas encore (arrivée depuis l'accueil) puis fait le rendu.
    await _bingoLoadActivePageContent();
  }
  saveUserPrefs({ activePage: 'bingo' });
}

function _homeGoToTlTierlist(tl) {
  const root = typeof _tlGroupRoot === 'function' ? _tlGroupRoot(tl) : tl;
  if (tl.folderId) _tlExpandFolderAncestors(tl.folderId);
  _tlLocalActiveTierlistId = root.id;
  _tlLocalNoSelection = false;
  saveUserPrefs({ activePage: 'tierlist', tlActiveTierlistId: root.id, tlNoSelection: false });
  // Liste active posée AVANT le changement de page : _switchPage charge son groupe puis fait le rendu (un seul).
  window._switchPage('tierlist');
}

// Ouverture de l'appli : aller directement sur la soirée en cours s'il y en a une (sinon on reste sur
// Dossiers), une seule fois par chargement. Attend les prefs (qui fixent le bingo/la liste actifs) et
// l'index Bingo (qui porte la soirée en cours), plus l'index Tier List si la soirée est une liste —
// appelée à la fin de _applyPrefsAndRender et du premier rendu de l'index Tier List. Jamais si
// l'utilisateur a déjà changé de page entre-temps, ni sur un lien direct de comparaison.
function _openCurrentEventAtStartupIfNeeded() {
  // _prefsAppliedOnce : ne jamais changer de page pendant qu'_applyPrefsAndRender est encore en cours
  // (son rendu de fin suppose la page qu'elle a vue au départ). Index Tier List toujours attendu : la
  // page affichée au démarrage (même Dossiers) doit être complète avant d'apparaître (cf _revealApp).
  if (_startupCeDone || !_prefsReady || !_firebaseReady || !_prefsAppliedOnce || !_tlIndexReady) return;
  _startupCeDone = true;
  if (_userNavigated || _compareTierlistIds.length >= 2) { _revealApp(); return; }
  const tl = state.currentEventTierlistId
    ? tlState.tierlists.find(t => t.id === state.currentEventTierlistId && !t.archived) : null;
  if (tl) {
    // Liste active posée AVANT le changement de page, pour que son contenu soit chargé par _switchPage.
    const rootId = _tlGroupRoot(tl).id;
    _tlLocalActiveTierlistId = rootId;
    _tlLocalNoSelection = false;
    _homeGoToTlTierlist(tl);
    _tlEnsureGroupLoaded(rootId).catch(() => {}).then(_revealApp);
    return;
  }
  const folderId = state.currentEventFolderId;
  const folder = folderId ? findFolderById(state.folders, folderId) : null;
  if (!folder) { _revealApp(); return; }
  _homeGoToBingoFolder(folderId)
    .then(() => _bingoEnsureSeasonLoaded(folderId))
    .catch(() => {}).then(_revealApp);
}

// Affiche la page (cachée au démarrage par body.app-loading) : après le rendu de la page de départ,
// une image plus tard pour laisser les derniers rendus (grilles, images) se poser. Filet de sécurité :
// affichée quoi qu'il arrive au bout de 10 s (connexion lente, erreur de chargement…), mais pas
// tant que la fenêtre de connexion est ouverte (elle reste visible, la page derrière n'a rien à montrer).
function _revealApp() {
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('app-loading')));
}
setTimeout(function _revealAppFallback() {
  if (!document.body.classList.contains('app-loading')) return;
  const authOpen = !document.getElementById('modal-auth')?.classList.contains('hidden');
  if (authOpen) { setTimeout(_revealAppFallback, 10000); return; }
  document.body.classList.remove('app-loading');
}, 10000);

function _homeRenderHero() {
  const btn = document.getElementById('home-btn-current-event');
  const lbl = document.getElementById('home-ce-label');
  if (!btn) return;

  const ceTl = state.currentEventTierlistId;
  if (ceTl) {
    const tl = (tlState.tierlists || []).find(t => t.id === ceTl && !t.archived);
    if (tl) {
      btn.style.display = 'inline-flex'; btn.style.visibility = '';
      if (lbl) {
        // Même construction de chemin que renderCurrentEventButton() : Tier List | dossiers | nom
        const parts = ['Tier list'];
        if (tl.folderId) {
          const folderParts = [];
          let current = (tlState.folders || []).find(f => f.id === tl.folderId);
          while (current) {
            folderParts.unshift(current.name);
            current = (tlState.folders || []).find(f => f.id === current.parentId);
          }
          parts.push(...folderParts);
        }
        parts.push(tl.name);
        lbl.textContent = parts.join(' \\ ');
      }
      return;
    }
    if (!_tlIndexReady) {
      // Index tierlist pas encore arrivé (course avec l'index bingo, qui déclenche aussi ce rendu) :
      // ne pas retomber sur le fallback bingo prématurément — réessayer au rendu suivant.
      btn.style.display = 'inline-flex'; btn.style.visibility = 'hidden'; // invisible mais garde sa place (espace du haut maintenu)
      return;
    }
  }
  const ceFolder = state.currentEventFolderId;
  if (ceFolder) {
    const folder = findFolderById(state.folders, ceFolder);
    if (folder) {
      btn.style.display = 'inline-flex'; btn.style.visibility = '';
      if (lbl) {
        const path = getFolderPath(state.folders, ceFolder);
        lbl.textContent = 'Bingo \\ ' + path.map(f => f.name).join(' \\ ');
      }
      return;
    }
  }
  btn.style.display = 'inline-flex'; btn.style.visibility = 'hidden'; // invisible mais garde sa place (espace du haut maintenu)
}

document.getElementById('home-btn-current-event')?.addEventListener('click', _goToCurrentEvent);


// ──────────────────────────────────────────────
// Réglages d'affichage — fonctionnalité admin, cf isAdmin() (Profil > Préférences)
// ──────────────────────────────────────────────
// Panneau flottant déplaçable (#as-panel, hors de <body>), sans fond sombre, fermé UNIQUEMENT par sa croix rouge.
// Réglages visibles par l'admin SEUL (les autres gardent le CSS d'origine, cf _asListen) ; Firebase `appStyle`
// (écriture réservée à l'admin) :
//   current    : { vars, rules, edits, icons, css, fonts }
//     vars  : {'--bg': '#000'}                         variables de :root
//     rules : {<id>: {sel, label, order, deep, props}} règles générales ajoutées (forcées, cf plus bas)
//     edits : {<id>: {sel, media, n, props}}           modifications EN PLACE d'une règle de style.css
//     icons : {'nom-lucide': 'NomRemplacant'}          dessin d'une icône Lucide remplacé partout
//   setups     : {<id>: {name, savedAt, data: <même forme que current>}}
//   autoBackup : {savedAt, data} — état sauvegardé automatiquement avant un chargement / une réinitialisation
// Trois mécanismes :
// - vars/rules/css/fonts → CSS généré dans <style id="lm-app-style"> (aussi recréé dès le <head> depuis
//   localStorage `lmAppStyleCss`). Chaque sélecteur reçoit :not(#as-panel):not(#as-panel *) : le panneau
//   n'est jamais touché, et ce :not ajoute la spécificité de 2 id qui, avec !important, passe devant tout
//   (y compris le texte blanc des boutons, la police et la graisse imposés par style.css). Revers : une
//   règle générale écrase aussi les états (survol, cochée…) — pour ceux-là, passer par edits.
//   Police et graisse : style.css les impose à tous les éléments (*), donc aussi appliquées au contenu.
// - edits → la règle de style.css elle-même est modifiée (CSSOM) : cascade et états inchangés. Règle
//   identifiée par media + sélecteur + n-ième occurrence (id = hash, clé Firebase valide) ; valeur d'origine
//   restaurée depuis le cssText capturé avant toute modif. Réappliqué dès l'exécution d'app.js depuis
//   localStorage `lmAppStyleState` (page encore masquée par app-loading : pas de clignotement).
// - icons → contenu des <svg class="lucide"> concernés remplacé (MutationObserver pour les icônes créées
//   plus tard), original gardé pour la restauration.
// Intégration d'un setup au CSS d'origine (faite par Claude sur demande : valeurs écrites en dur dans
// style.css…) : style.css porte alors `--as-baked: <date en ms>` dans :root. current.base = marque du CSS sur
// lequel les réglages ont été faits. base < marque : réglages déjà intégrés → ignorés, et le client admin les
// efface de Firebase (on repart d'une base propre). base > marque : cette page a un vieux style.css (pas
// rechargée depuis le déploiement) → réglages ignorés et panneau bloqué jusqu'au rechargement.
const AS_BASE = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--as-baked'), 10) || 0;
const AS_EXCL = ':not(#as-panel):not(#as-panel *)';
const AS_ALWAYS_DEEP = ['font-family', 'font-weight'];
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
  'text-decoration': [['none', 'Aucun'], ['underline', 'Souligné'], ['line-through', 'Barré'], ['overline', 'Trait au-dessus']],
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

let _asCur = { base: AS_BASE, vars: {}, rules: {}, edits: {}, icons: {}, css: '', fonts: '' };
let _asOutdated = false;      // page avec un style.css plus ancien que les réglages (cf AS_BASE)
let _asCommittedJSON = null;  // état connu de Firebase (empreinte stable), base de "Annuler"
let _asUndo = [];             // empreintes des états précédents
let _asListening = false;
let _asSetups = {};
let _asAutoBackup = null;
let _asSetupsListening = false;
let _asTab = 'inspect';
let _asOpenRuleId = null;     // règle générale dépliée (onglet Éléments)
let _asXOpen = null;          // règle de style.css dépliée (Tout le CSS + "Choisir dans la page")
let _asXQuery = '';
let _asXModOnly = false;
let _asXTimer = null;
let _asPreviewOff = false;
let _asPickCandidates = null; // { desc, list, now, other, icon } après "Choisir dans la page"
let _asPicking = false;
let _asArmed = null;          // bouton en attente de confirmation (2e clic)
let _asArmedTimer = null;
let _asPanel = null;
let _asIconNames = null;      // icônes utilisées par l'appli (page + code), chargées à la 1re ouverture de l'onglet
let _asIconTarget = null;     // icône à remplacer par le prochain clic dans la galerie
let _asIconUsedQuery = '';
let _asIconGalQuery = '';

const _asRef = () => window._db.ref('appStyle');
function _asEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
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
function _asScopeSel(sel, deepSuffix) {
  return _asSplitTop(sel).map(p => {
    const i = _asPseudoElIdx(p);
    if (deepSuffix) return i >= 0 ? null : p + deepSuffix + AS_EXCL;
    return i < 0 ? p + AS_EXCL : p.slice(0, i) + AS_EXCL + p.slice(i);
  }).filter(Boolean).join(',\n');
}
const _asCleanVal = v => String(v == null ? '' : v).replace(/!important/gi, '').replace(/[{};]/g, '').trim();
const _asCleanSel = s => String(s || '').replace(/[{}]/g, '').trim();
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
function _asIconSvg(s) {
  const inner = _asIconInner(s);
  return inner
    ? '<svg class="as-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>'
    : '<span class="as-ico as-n">?</span>';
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

function _asApply() {
  const css = _asBuildCss(_asCur);
  let el = document.getElementById('lm-app-style');
  if (!el) { el = document.createElement('style'); el.id = 'lm-app-style'; document.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
  el.disabled = _asPreviewOff;
  _asApplyEdits();
  _asApplyIcons(false);
  try {
    if (css) localStorage.setItem('lmAppStyleCss', css); else localStorage.removeItem('lmAppStyleCss');
    localStorage.setItem('lmAppStyleBase', String(_asCur.base));
    if (Object.keys(_asCur.edits).length || Object.keys(_asCur.icons).length) {
      localStorage.setItem('lmAppStyleState', JSON.stringify({ base: _asCur.base, edits: _asCur.edits, icons: _asCur.icons }));
    } else localStorage.removeItem('lmAppStyleState');
  } catch (e) {}
}

// ── Firebase ──
function _asListen() {
  // Réglages visibles par l'admin seul : les autres utilisateurs gardent le CSS d'origine (et ce qui aurait pu
  // rester en cache sur leur navigateur est effacé).
  if (!isAdmin()) { _asResetLocal(); return; }
  if (_asListening) return;
  _asListening = true;
  _asRef().child('current').on('value', snap => {
    _asCur = _asNormalize(snap.val());
    _asOutdated = _asCur.base > AS_BASE;
    if (_asCur.base !== AS_BASE) {
      const integrated = _asCur.base < AS_BASE && !_asIsEmpty(_asCur);
      _asCur = _asNormalize({ base: _asOutdated ? _asCur.base : AS_BASE });
      if (integrated && isAdmin()) { _asUndo = []; _asWrite(_asStable(_asCur)); }
    }
    const json = _asStable(_asCur);
    const changed = json !== _asCommittedJSON;
    _asCommittedJSON = json;
    _asApply();
    // Écho de sa propre écriture : pas de re-rendu (garderait le champ en cours de saisie).
    if (changed && _asPanelOpen()) _asRender();
  }, e => console.warn('appStyle load error:', e));
}
function _asUnlisten() {
  if (_asListening) { _asListening = false; _asRef().child('current').off(); }
  _asClosePanel();
  _asResetLocal();
}
// Apparence d'origine sur ce navigateur (utilisateur non admin, ou déconnexion).
function _asResetLocal() {
  _asCur = _asNormalize({ base: AS_BASE });
  _asCommittedJSON = null;
  _asUndo = [];
  _asPreviewOff = false;
  _asApply();
}
function _asWrite(json) {
  _asCommittedJSON = json;
  _asRef().child('current').set(sanitizeForFirebase(JSON.parse(json))).catch(e => console.warn('appStyle save error:', e));
}
// Enregistre l'état actuel pour tout le monde (+ point de retour pour "Annuler").
function _asIsEmpty(cur) {
  return !Object.keys(cur.vars).length && !Object.keys(cur.rules).length && !Object.keys(cur.edits).length
    && !Object.keys(cur.icons).length && !cur.css.trim() && !cur.fonts.trim();
}
function _asCommit() {
  if (_asOutdated) return;
  _asCur.base = AS_BASE;
  _asPrune(_asCur);
  _asApply();
  const json = _asStable(_asCur);
  if (json === _asCommittedJSON) return;
  if (_asCommittedJSON != null) { _asUndo.push(_asCommittedJSON); if (_asUndo.length > 100) _asUndo.shift(); }
  _asWrite(json);
  _asUpdateUndoBtn();
}
function _asDoUndo() {
  if (!_asUndo.length || _asOutdated) return;
  const json = _asUndo.pop();
  _asCur = _asNormalize(JSON.parse(json));
  _asApply();
  _asWrite(json);
  _asRender();
}
function _asSaveAutoBackup() {
  _asRef().child('autoBackup').set(sanitizeForFirebase({ savedAt: Date.now(), data: JSON.parse(_asStable(_asCur)) }))
    .catch(e => console.warn('appStyle backup error:', e));
}
function _asListenSetups(on) {
  if (on === _asSetupsListening) return;
  _asSetupsListening = on;
  const s = _asRef().child('setups'), b = _asRef().child('autoBackup');
  if (!on) { s.off(); b.off(); return; }
  s.on('value', snap => { _asSetups = snap.val() || {}; if (_asTab === 'setups') _asRender(); });
  b.on('value', snap => { _asAutoBackup = snap.val() || null; if (_asTab === 'setups') _asRender(); });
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
function _asPickMove(e) {
  const el = _asPickTarget(e), b = _asPickBox();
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
  if (el) _asInspect(el);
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
    + AS_BADGE_SPE + ' = un seul élément ou un endroit précis : passe plutôt par l\'onglet « Un élément précis ». Clique une catégorie pour la déplier.</div>';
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

// ── Inspecteur (onglet « Un élément précis ») ──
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
  _asTab = 'inspect';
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

// ── Éditeurs visuels : chaque réglage se fait à la souris, sans connaître la syntaxe CSS ──
// Chaque ligne (_asPropRow) choisit un éditeur selon la propriété (_asEditorFor) : couleur, taille, marges par
// côté, bordure, ombre, filtre, transformation, fond, police, choix… Ses contrôles portent data-c ; à chaque
// mouvement, _asCtlChanged recompose la valeur CSS (_asCompose) et l'écrit comme une saisie. La valeur exacte
// (champ texte) n'apparaît qu'avec « Détails techniques », sauf pour les réglages vraiment techniques.
let _asTech = false; // case « Détails techniques » (noms CSS, sélecteurs, valeur exacte)
try { _asTech = localStorage.getItem('lmAsTech') === '1'; } catch (e) {}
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
        + '</select><span class="as-hint">D\'autres polices : « Réglages généraux » › Couleurs de base et polices.</span>';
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
function _asPropRow(prop, label, kind, value, placeholder) {
  const cur = value !== '' ? value : placeholder;
  const ed = _asEditorFor(prop, cur);
  const rawVisible = ed === 'text' || (ed === 'background' && _asBgMode(cur) === 'raw');
  const extraCls = ed === 'box' && _asBoxVals(_asResolveVars(cur)).linked ? ' as-linked' : '';
  return '<div class="as-prop' + (value !== '' ? ' as-set' : '') + extraCls + '" data-prop="' + _asEsc(prop) + '" data-ed="' + ed + '"'
    + (ed === 'background' ? ' data-mode="' + _asBgMode(cur) + '"' : '') + '>'
    + '<div class="as-prop-head"><span class="as-pl">' + _asEsc(label) + (_asTech && !prop.startsWith('--') && label.indexOf(prop) < 0 ? ' <code>' + _asEsc(prop) + '</code>' : '') + '</span>'
    + '<span class="as-cur">' + _asFriendly(prop, ed, cur) + '</span>'
    + '<button type="button" data-act="clr" class="as-clr">↺ Origine</button>'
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
  _asListenSetups(false);
  _asPanel.classList.add('hidden');
}

function _asRender() {
  if (!_asPanelOpen()) return;
  const p = _asPanel;
  const tabs = [['inspect', 'Un élément précis'], ['general', 'Réglages généraux'], ['browse', 'Parcourir l\'appli'], ['icons', 'Icônes'],
    ['setups', 'Setups']].concat(_asTech ? [['css', 'CSS libre (expert)']] : []);
  if (_asTab === 'css' && !_asTech) _asTab = 'inspect';
  p.querySelector('.as-tabs').innerHTML = tabs.map(([k, l]) => '<button type="button" data-act="tab" data-tab="' + k + '" class="' + (_asTab === k ? 'as-on' : '') + '">' + l + '</button>').join('');
  p.querySelector('.as-bar').innerHTML = '<button type="button" data-act="undo"></button>'
    + '<label><input type="checkbox" data-f="preview"' + (_asPreviewOff ? ' checked' : '') + '> Voir l\'appli d\'origine (sans tes réglages)</label>'
    + '<label><input type="checkbox" data-f="tech"' + (_asTech ? ' checked' : '') + '> Détails techniques</label>'
    + '<span class="as-msg">' + _asEsc(_asMsgText) + '</span>';
  _asUpdateUndoBtn();
  const body = p.querySelector('.as-body');
  const scroll = body.scrollTop;
  if (_asOutdated) {
    body.innerHTML = '<div class="as-hint">Une nouvelle version de l\'appli a été mise en ligne depuis l\'ouverture de cette page. '
      + 'Recharge la page (F5) avant de modifier les réglages.</div>';
    return;
  }
  const r = { inspect: _asRenderInspect, general: _asRenderGeneral, browse: _asRenderBrowse, rules: _asRenderRules, icons: _asRenderIcons, vars: _asRenderVars,
    css: _asRenderCss, setups: _asRenderSetups }[_asTab] || _asRenderInspect;
  body.innerHTML = r();
  _asMountColorPickers(body);
  body.scrollTop = scroll;
}

const _asAddPropRow = () => '<div class="as-row"><select data-f="addprop"><option value="">+ Ajouter un réglage…</option>'
  + AS_ADDABLE.map(p => '<option value="' + p + '">' + _asEsc(_asPropLabel(p)) + (_asTech && AS_PROP_LABELS[p] ? ' (' + p + ')' : '') + '</option>').join('')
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
    + '(' + AS_BADGE_GEN + ', ex. tous les boutons), soit à un élément précis (' + AS_BADGE_SPE + ', créé depuis « Un élément précis »).</div>'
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
    + 'Couleur, taille, épaisseur : bouton « Style ».</div>';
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
      + '<button type="button" data-act="icon-style">Style</button>'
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
  if (_asAutoBackup && _asAutoBackup.data) {
    h += '<div class="as-grp">Sauvegarde automatique</div><div class="as-setup" data-sid="__auto__"><span class="as-setup-name">État avant le dernier chargement / réinitialisation</span>'
      + '<span class="as-n">' + _asFmtDate(_asAutoBackup.savedAt) + '</span><button type="button" data-act="load-setup">Charger</button></div>';
  }
  h += '<div class="as-grp">Retour à l\'origine</div>'
    + '<div class="as-row"><button type="button" data-act="reset-all" class="as-danger">Tout réinitialiser (apparence d\'origine)</button></div>'
    + '<div class="as-grp">Rendre un setup définitif</div>'
    + '<div class="as-hint">Demande à Claude « intègre le setup &lt;nom&gt; » : il l\'écrit dans le CSS d\'origine, pour tout le monde. '
    + 'Après le push et le déploiement, les réglages de ce panneau se vident tout seuls (ils font alors partie de l\'origine).</div>'
    + '<div class="as-hint">Charger un setup ou tout réinitialiser enregistre d\'abord l\'état actuel dans la sauvegarde automatique. Le bouton « Annuler » permet aussi de revenir en arrière étape par étape.</div>';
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
      const max = Object.values(_asCur.rules).reduce((m, r) => Math.max(m, r.order), 0);
      _asCur.rules[id] = { sel, label: _asInspEl ? _asElName(_asInspEl) : sel, order: max + 1, deep: !!(_asInspEl && _asInspEl.closest('button')), props: {} };
    }
    _asCur.rules[id].props[row.dataset.prop] = val;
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
  if (r) r.props[row.dataset.prop] = val;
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
      else if (_asCur.rules[rid]) delete _asCur.rules[rid].props[row.dataset.prop];
      _asCommit(); _asRender();
      break;
    }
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
      _asRef().child('setups/' + sid).remove();
      break;
    case 'load-setup': {
      const src = sid === '__auto__' ? _asAutoBackup : _asSetups[sid];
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
document.getElementById('btn-open-appstyle').addEventListener('click', () => { closePrefsModal(); openAppStylePanel(); });
// Démarrage : règles de style.css modifiées et icônes remplacées réappliquées tout de suite (dernière
// version connue), avant l'affichage de la page ; Firebase prend le relais à la connexion.
try {
  const st = JSON.parse(localStorage.getItem('lmAppStyleState') || 'null');
  if (st && (+st.base || 0) === AS_BASE) {
    const n = _asNormalize(st);
    _asCur.edits = n.edits;
    _asCur.icons = n.icons;
    _asApplyEdits();
    _asApplyIcons(true);
  }
} catch (e) {}
