import Alpine from 'alpinejs'
import { getIdFromPath, getIntegrationConfig, navigateTo } from './common/utils'
import { DELETABLE_STATUSES, DELETED_INTEGRATION_KEY } from './constants/integrations-config'
import moment from 'moment'
import {
  deleteIntegration,
  getEvents,
  getIntegration,
  updateIntegrationOptions,
  updateIntegrationStatus,
  updateProviderConfiguration
} from './api-client'
import modal from './plugins/modal'

// What a failed request says, for the delete dialog: the API's message, or else the HTTP status (an error page's HTML
// is no message), or the network error
function failure(err) {
  if (err.body && typeof err.body === 'object') {
    return err.body.error || err.body.message || `HTTP ${err.status}`
  }
  return err.status ? `HTTP ${err.status} ${err.statusText || ''}`.trim() : err.message
}

// Whether the integration is still there: true, false (a 404), or null when that cannot be told either
async function exists(integrationId) {
  try {
    await getIntegration(integrationId)
    return true
  } catch (err) {
    return err.status === 404 ? false : null
  }
}

export const integrationPage = {
  integration: {},
  actionModal: modal({
    ref: 'integrationModal',
    data: {
      inProgress: false,
      operation: null,
      integration: null
    },
    onShow: (self, data) => {
      data.error = null
      data.inProgress = false
    },
    onHide: async (self) => {
      self.operation = null
      if (self.page) {
        await self.page.loadIntegration()
      }
    }
  }),
  deleteModal: modal({
    ref: 'deleteModal',
    // A delete in flight can take as long as the engine's answer: no closing it on a stray click or Escape
    modalOptions: { backdrop: 'static', closable: false },
    data: {
      integration: null,
      confirmText: '',
      inProgress: false,
      error: null,
      gone: false,
      recent: {}
    },
    onShow: (self, data) => {
      self.page.loadRecentOrders(data)
      data.confirmText = ''
      data.inProgress = false
      data.error = null
      data.gone = false
      // The safe choice has the focus: Enter or Space on opening cancels
      setTimeout(() => document.getElementById('delete-cancel')?.focus(), 0)
    }
  }),
  optionsModal: modal({
    ref: 'optionsModal',
    data: {
      options: '',
      inProgress: false,
      error: null
    },
    onShow: (self) => {
      self.data.error = null
      self.data.inProgress = false
      self.data.options = JSON.stringify(self.page.integration.integrationOptions, null, 2)
    },
    onHide: async (self) => {
      if (self.page) {
        await self.page.loadIntegration()
      }
    }
  }),
  providerConfigModal: modal({
    ref: 'providerConfigModal',
    data: {
      config: '',
      inProgress: false,
      error: null
    },
    onShow: (self) => {
      self.data.error = null
      self.data.inProgress = false
      self.data.config = JSON.stringify(self.page.integration.providerConfiguration?.configurationOptions, null, 2)
    },
    onHide: async (self) => {
      if (self.page) {
        await self.page.loadIntegration()
      }
    }
  }),
  async init() {
    this.actionModal.page = this
    this.deleteModal.page = this
    this.optionsModal.page = this
    this.providerConfigModal.page = this
    await this.loadIntegration()
  },
  async loadIntegration() {
    const integration = await getIntegration(getIdFromPath())
    Alpine.store('title').set(`Integration ${integration.id}`)
    const cfg = getIntegrationConfig(integration.status)
    integration.color = cfg.color
    integration.operations = cfg.operations
    this.integration = integration
  },
  async updateIntegrationStatus(data) {
    data.error = null
    data.inProgress = true
    await updateIntegrationStatus(data.integration.id, data.operation)
      .then(() => {
        data.inProgress = false
        this.actionModal.close()
        Alpine.store('alert')
          .set('info', `Integration ${data.integration.id} ${data.operation}${data.operation === 'stop' ? 'p' : ''}ed.`)
      })
      .catch(err => {
        data.inProgress = false
        data.error = {
          message: err.body.error
        }
      })
  },
  // How recently orders came through it: one the PIMS still uses must not be deleted unseen. The admin events
  // route reads at most 31 days, which is the window that matters here
  async loadRecentOrders(data) {
    data.recent = { loading: true }
    const date = [moment().subtract(30, 'days').startOf('day').toISOString(), moment().endOf('day').toISOString()]
    try {
      const page = await getEvents({ integrations: [data.integration.id], types: ['order:created'], date }, 1, 1)
      data.recent = { total: page.total, capped: page.totalCapped, latest: page.data[0]?.createdAt }
    } catch (err) {
      data.recent = { error: true }
    }
  },
  canDelete() {
    return DELETABLE_STATUSES.includes(this.integration.status)
  },
  // Called as page.confirmDelete from the dialog, so that `this` is the page and not the dialog's merged scope (whose
  // `integration` would take the page's assignments). It re-reads the status first: the page may be stale, as another
  // admin or a batch start may have started it since. The route stops it in the engine before deleting, but answers
  // 200 whether or not that stop worked: a running integration is stopped through Stop, which reports a failure, and
  // is never deleted from here
  async confirmDelete(data) {
    const id = data.integration.id
    data.error = null
    data.inProgress = true
    try {
      const current = await getIntegration(id)
      if (!DELETABLE_STATUSES.includes(current.status)) {
        await this.loadIntegration()
        data.integration = this.integration
        return this.deleteRefused(data,
          `It is ${current.status} now. Stop it first: only a stopped or new integration can be deleted.`)
      }
    } catch (err) {
      return err.status === 404
        ? this.deleteGone(data)
        : this.deleteRefused(data, `The integration was not deleted: ${failure(err)}`)
    }
    try {
      await deleteIntegration(id)
    } catch (err) {
      if (err.status === 404) {
        return this.deleteGone(data)
      }
      // The answer can be lost after dmi-api deleted it, as when a proxy gives up while dmi-api waits for the engine:
      // ask again before saying it was not deleted
      const stillThere = await exists(id)
      if (stillThere === true) {
        return this.deleteRefused(data, `The integration was not deleted: ${failure(err)}`)
      }
      if (stillThere === null) {
        return this.deleteRefused(data, 'Whether the integration was deleted is not known: the integrations list ' +
          `shows it only if it was not. The error: ${failure(err)}`)
      }
    }
    // Back to the list, which no longer shows it, and says it was deleted
    sessionStorage.setItem(DELETED_INTEGRATION_KEY, id)
    navigateTo('/integrations')
  },
  deleteRefused(data, message) {
    data.error = { message }
    data.inProgress = false
  },
  // Deleted already, by another tab or another admin: this page is stale, so the dialog's way out is the list
  deleteGone(data) {
    data.gone = true
    data.error = { message: 'This integration was not found: it may have been deleted already.' }
    data.inProgress = false
  },
  backToList() {
    navigateTo('/integrations')
  },
  async saveOptions(data) {
    data.error = null
    data.inProgress = true
    let opts
    try {
      opts = JSON.parse(data.options)
    } catch (e) {
      data.inProgress = false
      data.error = { message: 'Invalid JSON.' }
      return
    }
    await updateIntegrationOptions(this.integration.id, opts)
      .then(() => {
        data.inProgress = false
        this.optionsModal.close()
        Alpine.store('alert').set('info', 'Integration options updated.')
      })
      .catch(err => {
        data.inProgress = false
        data.error = { message: err.body.error }
      })
  },
  async saveProviderConfig(data) {
    data.error = null
    data.inProgress = true
    let cfg
    try {
      cfg = JSON.parse(data.config)
    } catch (e) {
      data.inProgress = false
      data.error = { message: 'Invalid JSON.' }
      return
    }
    await updateProviderConfiguration(this.integration.providerConfiguration.id, { configuration: cfg })
      .then(() => {
        data.inProgress = false
        this.providerConfigModal.close()
        Alpine.store('alert').set('info', 'Provider configuration updated.')
      })
      .catch(err => {
        data.inProgress = false
        data.error = { message: err.body.error }
      })
  }
}
