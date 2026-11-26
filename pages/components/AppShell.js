// The signed-in frame around every screen: sidebar and header.
class AppShell {
  constructor(page) {
    this.page = page;
  }

  get navigation() {
    return this.page.getByRole('navigation', { name: 'Main navigation' });
  }

  /** Sidebar link by module name. Matches the start, so "Dashboard SOON" counts as Dashboard. */
  navLink(moduleName) {
    const escaped = moduleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.navigation.getByRole('link', { name: new RegExp(`^${escaped}\\b`) });
  }

  async goTo(moduleName) {
    await this.navLink(moduleName).click();
  }
}

module.exports = { AppShell };
