// OAE: when the sign-in page offers exactly one company login and nothing went wrong, follow it
// straight away, so people never see Keycloak. A browser navigation (not an HTTP redirect) is used
// on purpose: the Claude Gateway device page's Content-Security-Policy only lets its form redirect
// to Keycloak, so a server-side redirect on to the company login (Keycloak's Identity Provider
// Redirector or a kc_idp_hint) is silently dropped by the browser. The page stays hidden until this
// is decided, so it never flashes. It follows the link at most once a minute per tab, so a failed
// company sign-in comes back to this page (with its error) instead of looping.
(function () {
  var root = document.documentElement;
  root.style.visibility = "hidden";
  function show() { root.style.visibility = ""; }
  setTimeout(show, 3000); // never leave a blank page if anything below fails
  function go() {
    if (!document.getElementById("kc-form-login")) return show();
    if (document.querySelector("#input-error, .pf-v5-c-alert.pf-m-danger, .pf-v5-c-alert.pf-m-warning, .alert-error")) return show();
    var links = document.querySelectorAll("#kc-social-providers a[id^=\"social-\"]");
    if (links.length !== 1) return show();
    try {
      var last = Number(sessionStorage.getItem("oae-auto-idp") || 0);
      if (Date.now() - last < 60000) return show();
      sessionStorage.setItem("oae-auto-idp", String(Date.now()));
    } catch (e) { /* no storage: still follow once */ }
    window.location.replace(links[0].href);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
