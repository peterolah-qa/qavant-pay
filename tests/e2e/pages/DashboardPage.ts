import type { Locator, Page } from '@playwright/test'

export class DashboardPage {
  constructor(private readonly page: Page) {}

  get screen(): Locator {
    return this.page.getByTestId('dashboard-screen')
  }
  get balance(): Locator {
    return this.page.getByTestId('balance-amount')
  }
  get holder(): Locator {
    return this.page.getByTestId('dashboard-holder')
  }
  get operationalId(): Locator {
    return this.page.getByTestId('operational-id')
  }
  get hideAmounts(): Locator {
    return this.page.getByRole('button', { name: 'Hide amounts' })
  }
  get trend(): Locator {
    return this.page.getByTestId('trend')
  }
  get pocketEur(): Locator {
    return this.page.getByTestId('pocket-EUR')
  }
  get request(): Locator {
    return this.page.getByTestId('action-request')
  }
  get convert(): Locator {
    return this.page.getByTestId('action-convert')
  }
  get seeAll(): Locator {
    return this.page.getByTestId('dashboard-see-all')
  }
  get recentTransactions(): Locator {
    return this.page.locator('[data-testid^="recent-tx-"]')
  }
}
