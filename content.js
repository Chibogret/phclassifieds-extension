// ═══════════════════════════════════════════════════════════════
// PHClassifieds — Sleek Marketplace Content Script
// ═══════════════════════════════════════════════════════════════

let cardIndex = 0;
if (typeof marked !== 'undefined') {
  marked.setOptions({
    gfm: true,
    breaks: true,
    headerIds: false,
    mangle: false
  });
}

// ── Helpers ──────────────────────────────────────────────────

function escapeHTML(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function extractPrice(title) {
  const priceRegex = /(?:₱|PHP|Php|php)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?)/i;
  const match = title.match(priceRegex);
  return match ? { display: `₱${match[1]}`, hasPrice: true } : { display: 'Make an Offer', hasPrice: false };
}


function extractTitle(post) {
  return post.getAttribute('post-title') ||
    post.querySelector('h1, h2, h3, [slot="title"]')?.innerText.trim() ||
    "Untitled Listing";
}

function extractFlair(post) {
  const flairNode = post.querySelector('[slot="post-flair"] shreddit-post-flair');
  return flairNode ? flairNode.innerText.trim() : null;
}

function classifyTitleOrFlair(flairText, rawTitle) {
  const lower = (flairText || '').toLowerCase() + ' ' + (rawTitle || '').toLowerCase();
  
  if (lower.includes('sold') || lower.includes('closed')) return { flair: 'SOLD', flairClass: 'sold' };
  if (lower.includes('hiring')) return { flair: 'HIRING', flairClass: 'hiring' };
  if (lower.includes('hire me') || lower.includes('for hire')) return { flair: 'FOR HIRE', flairClass: 'for-hire' };
  if (lower.includes('task') || lower.includes('commission')) return { flair: 'TASK', flairClass: 'task' };
  if (lower.includes('sell') || lower.includes('wts') || lower.includes('for sale')) return { flair: flairText || 'SELLING', flairClass: 'selling' };
  if (lower.includes('buy') || lower.includes('wtb')) return { flair: flairText || 'BUYING', flairClass: 'buying' };
  if (lower.includes('lf') || lower.includes('looking for') || lower.includes('iso')) return { flair: flairText || 'LOOKING FOR', flairClass: 'looking-for' };
  if (lower.includes('trad') || lower.includes('wtt') || lower.includes('swap')) return { flair: flairText || 'TRADING', flairClass: 'trading' };
  
  return { flair: flairText || null, flairClass: null };
}

function extractCondition(title) {
  const conditions = [
    { pattern: /\b(?:BNEW|Brand\s*New|BNIB)\b/i, label: 'Brand New' },
    { pattern: /\bSealed\b/i, label: 'Sealed' },
    { pattern: /\b(?:Like\s*New|Mint)\b/i, label: 'Like New' },
    { pattern: /\b(?:Used|Preloved|Pre-loved)\b/i, label: 'Used' },
    { pattern: /\bSlightly\s*Used\b/i, label: 'Slightly Used' },
    { pattern: /\b(?:Defective|For\s*Parts)\b/i, label: 'Defective' },
    { pattern: /\bRFS\b/i, label: 'RFS' },
    { pattern: /\bNegotiable\b/i, label: 'Negotiable' },
  ];
  for (const c of conditions) {
    if (c.pattern.test(title)) return c.label;
  }
  return null;
}

function extractImages(post) {
  const images = [];

  const addImage = (src) => {
    if (src && !src.startsWith('data:image') && !src.includes('snoo') && !src.includes('avatar') && !src.includes('award')) {
      let cleanSrc = src.replace(/&amp;/g, '&');
      let base = cleanSrc.split('?')[0];
      // Deduplicate images by checking base URL
      if (!images.some(img => img.split('?')[0] === base)) {
        images.push(cleanSrc);
      }
    }
  };

  // 1. Broadest check for gallery/carousel structures in new Reddit
  const galleryItems = post.querySelectorAll('shreddit-gallery img, shreddit-gallery faceplate-img, gallery-carousel img, gallery-carousel faceplate-img, ul li img');
  galleryItems.forEach(img => {
    addImage(img.src || img.getAttribute('src'));
  });

  if (images.length > 0) return images;

  // 2. Fallback to single/preview image
  const img = post.querySelector('img.preview, faceplate-img, [slot="thumbnail"] img');
  if (img) addImage(img.src || img.getAttribute('src'));
  
  if (images.length > 0) return images;

  // 3. Fallback to content-href if it links to an image
  const href = post.getAttribute('content-href');
  if (href && href.match(/\.(jpeg|jpg|gif|png|webp)$/i)) {
    addImage(href);
  }

  return images;
}

function extractTimeAgo(post) {
  const timeEl = post.querySelector('time, faceplate-timeago');
  if (timeEl) {
    const datetime = timeEl.getAttribute('datetime') || timeEl.getAttribute('ts');
    if (datetime) {
      const diff = Date.now() - new Date(datetime).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return 'Just now';
      if (mins < 60) return `${mins}m ago`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      if (days < 30) return `${days}d ago`;
      return `${Math.floor(days / 30)}mo ago`;
    }
    const text = timeEl.innerText?.trim();
    if (text) return text;
  }
  return '';
}

// ── Core Rendering ─────────────────────────────────────────

function renderProductCard(post) {
  // Promoted posts are hidden by CSS.
  if (post.hasAttribute('promoted')) return;

  const currentPostId = post.getAttribute('id') || post.getAttribute('permalink');
  const existingPostId = post.dataset.renderedPostId;
  const imageUrls = extractImages(post);
  const existingCount = parseInt(post.dataset.imageCount || "-1", 10);
  
  if (post.dataset.rendered === "true") {
    if (currentPostId === existingPostId) {
      // If we haven't found more images for the SAME post, don't re-render
      if (imageUrls.length <= existingCount) {
        return;
      }
    }
    // Otherwise (post changed or more images found), remove the old card and re-render
    const oldCard = post.querySelector('.ecom-card');
    if (oldCard) oldCard.remove();
  }

  const rawTitle = extractTitle(post);
  const title = rawTitle;
  const { display: price, hasPrice } = extractPrice(rawTitle);
  const author = post.getAttribute('author') || 'Anonymous';
  
  const rawLower = rawTitle.toLowerCase();
  
  const originalFlairText = extractFlair(post);
  const classification = classifyTitleOrFlair(originalFlairText, rawTitle);
  let flair = classification.flair;
  let flairClass = classification.flairClass;
  
  const isAsap = rawLower.includes('asap');
  const condition = extractCondition(rawTitle);
  const timeAgo = extractTimeAgo(post);
  const postUrl = post.querySelector('a[slot="title"]')?.href || post.getAttribute('content-href') || window.location.href;

  const card = document.createElement('div');
  card.className = `ecom-card${isAsap ? ' ecom-card--asap' : ''}`;
  card.style.animationDelay = `${cardIndex * 0.04}s`;
  cardIndex++;

  const flairHtml = flair ? `<div class="ecom-flair${flairClass ? ` ecom-flair--${flairClass}` : ''}">${flair}</div>` : '';
  const conditionHtml = condition ? `<div class="ecom-condition">${condition}</div>` : '';

  let imageHtml = '';
  let indicatorsHtml = '';

  if (imageUrls.length === 0) {
    const textBody = post.querySelector('[slot="text-body"]')?.innerText?.trim() || post.querySelector('.md')?.innerText?.trim() || 'No Photo Provided';
    const previewText = textBody.length > 200 ? textBody.slice(0, 200) + '...' : textBody;
    imageHtml = `<div class="ecom-img-placeholder" style="cursor: zoom-in;">
      <div class="ecom-markdown-preview" style="padding: 28px 12px 12px 12px; font-size: 11px; text-transform: none; text-align: left; color: #555; overflow: hidden; width: 100%; height: 100%; box-sizing: border-box; display: -webkit-box; -webkit-line-clamp: 8; -webkit-box-orient: vertical;">${previewText}</div>
    </div>`;
  } else if (imageUrls.length === 1) {
    imageHtml = `<div class="ecom-img-wrapper" style="cursor: zoom-in;">
      <img src="${imageUrls[0]}" alt="Product" loading="lazy" onerror="this.parentElement.innerHTML='<div class=\\'ecom-img-placeholder\\'>Image Unavailable</div>';" />
    </div>`;
  } else {
    // Build Carousel
    const slides = imageUrls.map(img => 
      `<div class="ecom-img-wrapper" style="cursor: zoom-in;">
        <img src="${img}" alt="Product Gallery" loading="lazy" />
      </div>`
    ).join('');
    imageHtml = `<div class="ecom-carousel">${slides}</div>`;
    
    // Connect link on clicks to the wrapper to not interfere with swiping
    
    const dotsHtml = imageUrls.map(() => `<div class="ecom-dot"></div>`).join('');
    indicatorsHtml = `
      <div class="ecom-indicators">${dotsHtml}</div>
      <button class="ecom-nav left-nav" aria-label="Previous">❮</button>
      <button class="ecom-nav right-nav" aria-label="Next">❯</button>
    `;
  }

  const safeAuthor = escapeHTML(author);
  const safeTimeAgo = escapeHTML(timeAgo);

  const timeHtml = safeTimeAgo ? `<span class="ecom-time">${safeTimeAgo}</span>` : '';
  const initial = safeAuthor.charAt(0).toUpperCase();

  const originalFlairHtml = originalFlairText ? `<div class="ecom-original-flair">${escapeHTML(originalFlairText)}</div>` : '';

  card.innerHTML = `
    <div class="ecom-img-container">
      ${flairHtml}
      ${conditionHtml}
      ${imageHtml}
      ${indicatorsHtml}
    </div>
    <div class="ecom-details">
      <h3 class="ecom-title" title="${escapeHTML(rawTitle)}">${escapeHTML(title)}</h3>
      <div class="ecom-bottom">
        ${
          !hasPrice 
            ? `<span class="ecom-price ecom-price--offer">Make an Offer</span>` 
            : `<span class="ecom-price">${price}</span>`
        }
        <div class="ecom-seller">
          <a href="https://www.reddit.com/user/${safeAuthor}/" target="_blank" class="ecom-seller-name">
            <span class="ecom-seller-avatar">${initial}</span>
            <span>u/${safeAuthor}</span>
          </a>
          ${originalFlairHtml}
        </div>
      </div>
      ${timeHtml}
    </div>
  `;

  post.appendChild(card);
  post.dataset.rendered = "true";
  post.dataset.imageCount = imageUrls.length;
  post.dataset.renderedPostId = currentPostId;

  // Bug 2 Fix: Poll for asynchronous hydration of galleries after SPA navigation.
  const hasGalleryComponent = post.querySelector('shreddit-gallery, gallery-carousel') !== null;
  if (hasGalleryComponent && imageUrls.length <= 1) {
    const pollerKey = `poller_${currentPostId}`;
    if (!post.dataset[pollerKey]) {
      post.dataset[pollerKey] = "true";
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        if (attempts > 10 || !post.isConnected) {
          clearInterval(interval);
          return;
        }
        renderProductCard(post);
        const updatedCount = parseInt(post.dataset.imageCount || "0", 10);
        if (updatedCount > 1) {
           clearInterval(interval);
        }
      }, 500);
    }
  }
}

// ── Observer for Infinite Scroll ────────────────────────────

let observerDebounce;
const globalPostsToCheck = new Set();

const observer = new MutationObserver((mutations) => {
  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (node.nodeName?.toLowerCase() === 'shreddit-post') {
        globalPostsToCheck.add(node);
      } else if (node.querySelectorAll) {
        node.querySelectorAll('shreddit-post').forEach(p => globalPostsToCheck.add(p));
        // If an image or gallery is added, check its parent post
        if (node.nodeName?.toLowerCase() === 'img' || node.nodeName?.toLowerCase() === 'faceplate-img' || node.nodeName?.toLowerCase() === 'gallery-carousel') {
           const parentPost = node.closest('shreddit-post');
           if (parentPost) globalPostsToCheck.add(parentPost);
        } else {
           const imgs = node.querySelectorAll('img, faceplate-img, gallery-carousel');
           if (imgs.length > 0) {
              const parentPost = node.closest('shreddit-post');
              if (parentPost) globalPostsToCheck.add(parentPost);
           }
        }
      }
    });

    if (mutation.target.nodeName?.toLowerCase() === 'shreddit-post') {
       globalPostsToCheck.add(mutation.target);
    } else if (mutation.target.nodeName?.toLowerCase() === 'gallery-carousel' || mutation.target.nodeName?.toLowerCase() === 'shreddit-gallery') {
       const parentPost = mutation.target.closest('shreddit-post');
       if (parentPost) globalPostsToCheck.add(parentPost);
    }
  });

  clearTimeout(observerDebounce);
  observerDebounce = setTimeout(() => {
    const posts = Array.from(globalPostsToCheck);
    globalPostsToCheck.clear();
    posts.forEach(post => {
      if (post.isConnected) renderProductCard(post);
    });
  }, 100);
});

observer.observe(document.body, { childList: true, subtree: true });

// ── Extension Toggle Control ───────────────────────────────

function setupToggleButton() {
  if (document.getElementById('phc-toggle-btn')) return;

  const isEnabled = localStorage.getItem('phc_ui_enabled') !== 'false';
  if (isEnabled) {
    document.body.classList.add('phc-enabled');
  }

  const btn = document.createElement('button');
  btn.id = 'phc-toggle-btn';
  btn.className = 'phc-toggle-btn';
  btn.innerText = isEnabled ? '✨ PHC UI: ON' : '✨ PHC UI: OFF';
  
  btn.addEventListener('click', () => {
    const currentlyEnabled = document.body.classList.contains('phc-enabled');
    if (currentlyEnabled) {
      document.body.classList.remove('phc-enabled');
      localStorage.setItem('phc_ui_enabled', 'false');
      btn.innerText = '✨ PHC UI: OFF';
    } else {
      document.body.classList.add('phc-enabled');
      localStorage.setItem('phc_ui_enabled', 'true');
      btn.innerText = '✨ PHC UI: ON';
    }
  });
  
  document.body.appendChild(btn);
}

// ── Image Modal Overlay ──────────────────────────────────────

function setupImageModal() {
  if (document.getElementById('phc-image-modal')) return;

  const modalHtml = `
    <div id="phc-image-modal" class="phc-modal" style="display: none;">
      <div class="phc-modal-backdrop"></div>
      <img class="phc-modal-img" src="" alt="Fullscreen View" style="display: none;" />
      <div class="phc-modal-content-text" style="display: none;"></div>
      <button class="phc-modal-close" aria-label="Close Modal">✕</button>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHtml);

  const modal = document.getElementById('phc-image-modal');
  const backdrop = modal.querySelector('.phc-modal-backdrop');
  const closeBtn = modal.querySelector('.phc-modal-close');
  const imgEl = modal.querySelector('.phc-modal-img');
  const textEl = modal.querySelector('.phc-modal-content-text');

  const closeModal = () => {
    modal.style.display = 'none';
    imgEl.src = '';
    imgEl.style.display = 'none';
    textEl.style.display = 'none';
    textEl.innerHTML = '';
    document.body.style.overflow = '';
  };

  backdrop.addEventListener('click', closeModal);
  closeBtn.addEventListener('click', closeModal);
  
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.style.display !== 'none') {
      closeModal();
    }
  });
}

function openModal({ type, src, content }) {
  const modal = document.getElementById('phc-image-modal');
  const imgEl = modal.querySelector('.phc-modal-img');
  const textEl = modal.querySelector('.phc-modal-content-text');
  
  if (type === 'image') {
    imgEl.src = src;
    imgEl.style.display = 'block';
    textEl.style.display = 'none';
  } else {
    textEl.innerHTML = content;
    textEl.style.display = 'block';
    imgEl.style.display = 'none';
  }

  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';
}

// ── Kickstart ───────────────────────────────────────────────

const initStore = () => {
  setupToggleButton();
  setupImageModal();
  document.querySelectorAll('shreddit-post').forEach(renderProductCard);
};

initStore();
setTimeout(initStore, 1500);
setTimeout(initStore, 3500);

// ── Event Delegation ────────────────────────────────────────

document.addEventListener('click', (e) => {
  const card = e.target.closest('.ecom-card');
  if (!card) return;
  const post = card.closest('shreddit-post');
  if (!post) return;

  // 1. Navigation buttons
  const leftNav = e.target.closest('.left-nav');
  if (leftNav && card.contains(leftNav)) {
    e.preventDefault(); e.stopPropagation();
    const carousel = card.querySelector('.ecom-carousel');
    if (carousel) carousel.scrollBy({ left: -carousel.clientWidth, behavior: 'smooth' });
    return;
  }
  const rightNav = e.target.closest('.right-nav');
  if (rightNav && card.contains(rightNav)) {
    e.preventDefault(); e.stopPropagation();
    const carousel = card.querySelector('.ecom-carousel');
    if (carousel) carousel.scrollBy({ left: carousel.clientWidth, behavior: 'smooth' });
    return;
  }

  // 2. Image Modal
  const wrapper = e.target.closest('.ecom-img-wrapper');
  if (wrapper && card.contains(wrapper)) {
    e.preventDefault(); e.stopPropagation();
    const imgElement = wrapper.querySelector('img');
    if (imgElement) openModal({ type: 'image', src: imgElement.src });
    return;
  }

  // 3. Text Modal (Placeholder)
  const placeholder = e.target.closest('.ecom-img-placeholder');
  if (placeholder && card.contains(placeholder)) {
    e.preventDefault(); e.stopPropagation();
    const fullText = post.querySelector('[slot="text-body"]')?.innerText?.trim() || 
                     post.querySelector('.md')?.innerText?.trim() || 
                     post.querySelector('h1, h2, h3')?.innerText?.trim() || 
                     'No content available';
    const fullMarkdown = (typeof marked !== 'undefined') ? marked.parse(fullText) : fullText;
    openModal({ type: 'text', content: fullMarkdown });
    return;
  }

  // 4. Card Click (Open original post)
  if (!e.target.closest('a') && !e.target.closest('button')) {
    const postUrl = post.querySelector('a[slot="title"]')?.href || post.getAttribute('content-href') || window.location.href;
    window.open(postUrl, '_blank');
  }
});

document.addEventListener('scroll', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('ecom-carousel')) {
    const carouselEl = e.target;
    const card = carouselEl.closest('.ecom-card');
    if (!card) return;
    const dotsEls = card.querySelectorAll('.ecom-dot');
    const idx = Math.round(carouselEl.scrollLeft / carouselEl.clientWidth);
    dotsEls.forEach((dot, i) => {
      dot.style.background = (i === idx) ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.6)';
    });
  }
}, true);