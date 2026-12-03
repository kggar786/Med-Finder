const state = {
  query: "",
  category: "",
  limit: 30,
  medicines: [],
  total: 0,
  loading: false
};

const $ = (selector) => document.querySelector(selector);
const medicineGrid = $("#medicine-grid");
const resultsStatus = $("#results-status");
const loadMoreButton = $("#load-more");
const modal = $("#detail-modal");
const modalContent = $("#modal-content");
let toastTimer;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function money(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2
  }).format(number);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

async function api(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  let data;
  try { data = await response.json(); }
  catch { throw new Error("Server returned an unreadable response."); }
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

function buildQuery() {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.category) params.set("category", state.category);
  params.set("limit", String(state.limit));
  return `/api/medicines?${params.toString()}`;
}

function renderMedicineCard(medicine) {
  const brand = medicine.brand_name
    ? `<div class="med-brand">${escapeHtml(medicine.brand_name)}</div>`
    : `<div class="med-brand">Generic formulation</div>`;
  const composition = medicine.composition || "Composition not listed";
  return `
    <article class="medicine-card">
      <div class="med-card-top">
        <div class="med-icon" aria-hidden="true">✚</div>
        <div class="med-title-wrap">
          <h3 class="med-title">${escapeHtml(medicine.medicine_name)}</h3>
          ${brand}
        </div>
      </div>
      <span class="category-tag">${escapeHtml(medicine.category || "Other")}</span>
      <div class="med-meta">
        <div class="meta-row"><span class="meta-label">Composition</span><span class="meta-value">${escapeHtml(composition)}</span></div>
        <div class="meta-row"><span class="meta-label">Strength</span><span class="meta-value">${escapeHtml(medicine.strength || "Not listed")}</span></div>
        <div class="meta-row"><span class="meta-label">Form</span><span class="meta-value">${escapeHtml(medicine.dosage_form || "Not listed")}</span></div>
      </div>
      <div class="med-card-bottom">
        <div><div class="mrp-label">Catalogue MRP</div><div class="mrp-value">${money(medicine.mrp)}</div></div>
        <button class="details-button" data-details="${Number(medicine.medicine_id)}">View details ↗</button>
      </div>
    </article>`;
}

async function loadMedicines({ append = false } = {}) {
  state.loading = true;
  resultsStatus.classList.remove("error");
  if (!append) {
    medicineGrid.innerHTML = "";
    resultsStatus.classList.remove("hidden");
    resultsStatus.textContent = "Loading medicines…";
  }
  loadMoreButton.classList.add("hidden");

  try {
    const data = await api(buildQuery());
    state.medicines = append ? [...state.medicines, ...data.medicines] : data.medicines;
    state.total = data.count;
    renderMedicines();
  } catch (error) {
    if (!append) medicineGrid.innerHTML = "";
    resultsStatus.classList.remove("hidden");
    resultsStatus.classList.add("error");
    resultsStatus.textContent = `${error.message} Check that the backend and PostgreSQL are running.`;
    $("#results-count").textContent = "Unavailable";
  } finally {
    state.loading = false;
  }
}

function renderMedicines() {
  medicineGrid.innerHTML = state.medicines.map(renderMedicineCard).join("");
  resultsStatus.classList.toggle("hidden", state.medicines.length > 0);
  if (!state.medicines.length) {
    resultsStatus.textContent = state.query || state.category
      ? "No medicines matched. Try another medicine name or category."
      : "No medicines found in the catalogue yet.";
  }
  $("#results-count").textContent = `${state.total} ${state.total === 1 ? "medicine" : "medicines"}`;
  $("#results-title").textContent = state.query
    ? `Results for “${state.query}”`
    : state.category || "Browse medicines";
  $("#results-subtitle").textContent = state.category
    ? "Medicine catalogue entries in this category."
    : "Medicine details and sample catalogue MRP. Pharmacy comparisons are on the details view.";
  $("#results-eyebrow").textContent = state.query ? "SEARCH RESULTS" : "MEDICINE DIRECTORY";
  loadMoreButton.classList.toggle("hidden", state.medicines.length >= state.total || state.total === 0);
  document.querySelectorAll(".category-card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.category === state.category);
  });
}

async function openMedicineDetails(id) {
  modalContent.innerHTML = `<div class="status-message">Loading medicine details…</div>`;
  modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";

  try {
    const [medicine, priceData] = await Promise.all([
      api(`/api/medicines/${id}`),
      api(`/api/medicines/${id}/prices`)
    ]);

    const tags = [medicine.category, medicine.strength, medicine.dosage_form]
      .filter(Boolean).map((tag) => `<span>${escapeHtml(tag)}</span>`).join("");
    const priceRows = priceData.prices.map((price) => `
      <div class="price-row">
        <div class="price-pharmacy">
          <strong>${escapeHtml(price.pharmacy_name)}</strong>
          <small>${escapeHtml(price.branch_name || "")} · ${escapeHtml(price.address || "")}</small>
          <small>${price.phone ? `Phone: ${escapeHtml(price.phone)}` : "Phone not listed"} · ${escapeHtml(price.city || "")}</small>
        </div>
        <div class="price-number">
          <strong>${money(price.selling_price)}</strong>
          <del>${money(price.mrp)}</del>
        </div>
        <span class="discount-badge">${Number(price.discount_percent).toFixed(0)}% off</span>
      </div>`).join("");

    modalContent.innerHTML = `
      <div class="detail-head">
        <div class="detail-med-icon">✚</div>
        <div>
          <div class="eyebrow">MEDICINE DETAILS</div>
          <h2 id="modal-title">${escapeHtml(medicine.medicine_name)}</h2>
          <p>${escapeHtml(medicine.brand_name || "Generic formulation")}</p>
          <div class="detail-tags">${tags}</div>
        </div>
      </div>
      <div class="detail-description">
        <h3>Catalogue information</h3>
        <p><strong>Composition:</strong> ${escapeHtml(medicine.composition || "Not listed")}<br>
        <strong>General use:</strong> ${escapeHtml(medicine.uses || "Not listed")}<br>
        <strong>Notes:</strong> ${escapeHtml(medicine.description || "No additional description listed.")}<br>
        <strong>Catalogue MRP:</strong> ${money(medicine.mrp)}</p>
      </div>
      <section class="price-section">
        <h3>Pharmacy price comparison</h3>
        <p class="small-note">Demo prices and discounts for academic use only; not verified live offers. Contact the pharmacy to confirm availability and current price.</p>
        <div class="price-list">${priceRows || `<div class="no-prices">No pharmacy price has been listed for this medicine.</div>`}</div>
      </section>
      <p class="small-note" style="margin-top:18px">Medicine information is not medical advice. Check the product packaging and consult a qualified healthcare professional.</p>`;
  } catch (error) {
    modalContent.innerHTML = `<div class="status-message error">${escapeHtml(error.message)}</div>`;
  }
}

function closeModal() {
  modal.classList.add("hidden");
  document.body.style.overflow = "";
}

async function loadPharmacies() {
  const grid = $("#pharmacy-grid");
  try {
    const pharmacies = await api("/api/pharmacies");
    grid.innerHTML = pharmacies.map((pharmacy) => `
      <article class="pharmacy-card">
        <div class="pharmacy-mark">＋</div>
        <div>
          <h3>${escapeHtml(pharmacy.pharmacy_name)}</h3>
          <div class="branch">${escapeHtml(pharmacy.branch_name || "Branch details not listed")}</div>
          <p>⌖ ${escapeHtml(pharmacy.address || "Address not listed")}</p>
          <p>☎ ${escapeHtml(pharmacy.phone || "Phone not listed")}</p>
          <span class="sample-tag">Demo listing — verify details</span>
        </div>
      </article>`).join("") || `<p class="status-message">No pharmacies configured.</p>`;
  } catch (error) {
    grid.innerHTML = `<p class="status-message error">${escapeHtml(error.message)}</p>`;
  }
}

$("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  state.query = $("#search-input").value.trim();
  state.category = "";
  state.limit = 30;
  loadMedicines();
  $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelectorAll("[data-search]").forEach((button) => {
  button.addEventListener("click", () => {
    state.query = button.dataset.search;
    state.category = "";
    state.limit = 30;
    $("#search-input").value = state.query;
    loadMedicines();
    $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

document.querySelectorAll("[data-category]").forEach((button) => {
  button.addEventListener("click", () => {
    state.category = button.dataset.category;
    state.query = "";
    state.limit = 30;
    $("#search-input").value = "";
    loadMedicines();
    $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

$("#clear-category").addEventListener("click", () => {
  state.category = "";
  state.query = "";
  state.limit = 30;
  $("#search-input").value = "";
  loadMedicines();
  $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
});

medicineGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-details]");
  if (button) openMedicineDetails(button.dataset.details);
});

loadMoreButton.addEventListener("click", () => {
  if (state.loading || state.medicines.length >= state.total) return;
  state.limit = Math.min(state.limit + 30, 100);
  loadMedicines();
});

modal.addEventListener("click", (event) => {
  if (event.target.matches("[data-close-modal]")) closeModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !modal.classList.contains("hidden")) closeModal();
});
document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach((item) => item.classList.remove("active"));
    link.classList.add("active");
  });
});

$("#year").textContent = new Date().getFullYear();
loadMedicines();
loadPharmacies();
