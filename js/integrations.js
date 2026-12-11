import { getIntegrationLog, getIntegrations, getOrganizations, getProviders, updateIntegrationStatus } from './api-client'
import Alpine from 'alpinejs'
import { delay, getIntegrationConfig, getProviderConfig, getQueryParams, integrationUrl } from './common/utils'
import { DELETED_INTEGRATION_KEY } from './constants/integrations-config'
import table from './plugins/table'
import modal from './plugins/modal'

// The latest log request: an answer to an earlier one (another integration's, or another page) is dropped
let logRequestId = 0

// One page of an integration's log, newest first, into the log modal's data
async function loadLogPage(data, page) {
  const requestId = ++logRequestId
  data.loading = true
  data.error = null
  try {
    const result = await getIntegrationLog(data.integration.id, page, data.limit)
    if (requestId !== logRequestId) return
    data.entries = result.data
    data.total = result.total
    data.page = page
  } catch (err) {
    if (requestId !== logRequestId) return
    data.error = { message: err.body?.message || err.message }
  } finally {
    if (requestId === logRequestId) data.loading = false
  }
}

export const integrations = {
  setTitle: () => {
    Alpine.store('title').set('Integrations')
  },

  // Back from a delete on the integration's page: say so, once. The alert renders HTML, so only an id goes into it
  noticeDeleted: () => {
    const deleted = sessionStorage.getItem(DELETED_INTEGRATION_KEY)
    if (deleted === null) return
    sessionStorage.removeItem(DELETED_INTEGRATION_KEY)
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deleted)) {
      Alpine.store('alert').set('info', `Integration ${deleted} deleted.`)
    }
  },

  // Table
  table: table({
    pageSize: 10,
    _search: {
      placeholder: 'Search by practice...'
    },
    getPage: async (page, pageSize) => {
      const query = getQueryParams()
      const providers = query.provider ? query.provider.split(',') : undefined
      const organizations = query.organization ? query.organization.split(',') : undefined
      const statuses = query.status ? query.status.split(',') : undefined
      const practices = query.practices ? query.practices.split(',') : undefined
      const search = query.search || undefined
      return await getIntegrations({ providers, organizations, statuses, practices, search }, page, pageSize)
    },
    processResults: (integrations) => {
      integrations.forEach(integration => {
        const integrationConfig = getIntegrationConfig(integration.status)
        const providerConfig = getProviderConfig(integration.providerConfiguration.providerId)
        integration.providerLabel = providerConfig?.label ?? integration.providerConfiguration.providerId
        integration.pageUrl = integrationUrl(integration.id)
        integration.operations = integrationConfig?.operations ?? []
        integration.color = integrationConfig?.color ?? 'gray'
        integration.tooltipData = Object.entries(integration.integrationOptions || {})
          .filter(([key]) => !key.toLowerCase().includes('password'))
          .map(([key, value]) => ({ key, value: String(value) }))
        integration._showTooltip = false
      })
    },
    filter: {
      organization: {
        id: 'organization',
        type: 'checkbox',
        label: 'Organization',
        updateQuery: true,
        items: async () => {
          return (await getOrganizations()).map((org) => {
            return {
              label: org.name,
              value: org.id
            }
          })
        }
      },
      provider: {
        id: 'provider',
        type: 'checkbox',
        label: 'Provider',
        updateQuery: true,
        items: async () => {
          return (await getProviders()).map((provider) => {
            return {
              label: getProviderConfig(provider.id).label,
              value: provider.id
            }
          })
        },
        dropdownOptions: {
          width: '52'
        }
      },
      status: {
        id: 'status',
        type: 'checkbox',
        label: 'Status',
        updateQuery: true,
        items: () => {
          return [
            {
              value: 'NEW',
              label: 'New'
            },
            {
              value: 'RUNNING',
              label: 'Running'
            },
            {
              value: 'STOPPED',
              label: 'Stopped'
            }
          ]
        }
      }
    },
    actions: [
      {
        label: 'Start',
        async onClick() {
          await this.batchActionsModal.open({
            operation: 'start',
            integrations: this.table.getSelection()
          })
        }
      },
      {
        label: 'Stop',
        async onClick() {
          await this.batchActionsModal.open({
            operation: 'stop',
            integrations: this.table.getSelection()
          })
        }
      },
      {
        label: 'Restart',
        async onClick() {
          await this.batchActionsModal.open({
            operation: 'restart',
            integrations: this.table.getSelection()
          })
        }
      },
      {
        label: 'Test',
        async onClick() {
          await this.batchActionsModal.open({
            operation: 'test',
            integrations: this.table.getSelection()
          })
        }
      }
    ]
  }),

  // Modals
  actionModal: modal({
    ref: 'integrationModal',
    data: {
      inProgress: false,
      operation: null,
      integration: null,
      result: null
    },
    onShow: (self, data) => {
      data.error = null
      data.result = null
      data.inProgress = false
    },
    onHide: (self) => {
      self.operation = null
    }
  }),
  logModal: modal({
    ref: 'integrationLogModal',
    data: {
      integration: null,
      entries: [],
      total: 0,
      page: 1,
      limit: 20,
      loading: false,
      error: null
    },
    onShow: async (self, data) => {
      data.entries = []
      data.total = 0
      await loadLogPage(data, 1)
    }
  }),

  async loadLogPage(data, page) {
    await loadLogPage(data, page)
  },

  batchActionsModal: modal({
    ref: 'actionsModal',
    data: {
      inProgress: false,
      operation: null,
      currentIntegration: {},
      done: 0,
      step: 0,
      logs: [],
      awaitingContinue: false,
      _continueResolver: null,
    },
    onShow: (self, data) => {
      data.inProgress = false
      data.error = null
      data.step = 0
      data.done = 0
      data.logs = []
      data.awaitingContinue = false
      data._continueResolver = null
    },
    onHide: async (self) => {
      if (self.data._continueResolver) {
        self.data._continueResolver(false)
        self.data._continueResolver = null
        self.data.awaitingContinue = false
      }
      await self.table.goToPage(1)
    }
  }),

  async updateIntegrationStatus(data) {
    data.error = null
    data.inProgress = true
    await updateIntegrationStatus(data.integration.id, data.operation)
      .then(res => {
        data.inProgress = false
        this.table.fetchData()
        if (data.operation === 'test') {
          data.result = { ok: true }
        } else {
          this.actionModal.close()
          Alpine.store('alert')
            .set('info', `Integration ${data.integration.id} ${data.operation}${data.operation === 'stop' ? 'p' : ''}ed.`)
        }
      })
      .catch(err => {
        data.inProgress = false
        data.error = {
          message: err.body?.error || err.message
        }
      })
  },

  async batchIntegrationOperations(data) {
    data.error = null
    data.inProgress = true
    data.step += 1

    for (const integration of data.integrations) {
      data.currentIntegration = integration
      const label = `${data.currentIntegration.id} (${data.currentIntegration.practice.name} - ${data.currentIntegration.providerConfiguration.providerId.toUpperCase()})`
      try {
        await updateIntegrationStatus(data.currentIntegration.id, data.operation)
        data.logs.push({
          status: 'ok',
          message: `${label}: Authentication successful`
        })
        data.done += 1
        data.step = Math.min(data.step + 1, data.integrations.length)
        await delay(500)
      } catch (err) {
        const errorMessage = `${label}: ${err.body?.error || err.message}`
        data.logs.push({ status: 'error', message: errorMessage })

        if (data.operation === 'test') {
          data.error = { message: errorMessage }
          const isLast = data.integrations.indexOf(integration) === data.integrations.length - 1
          if (!isLast) {
            data.awaitingContinue = true
            const shouldContinue = await new Promise(resolve => {
              data._continueResolver = resolve
            })
            data.awaitingContinue = false
            data._continueResolver = null
            if (!shouldContinue) {
              data.inProgress = false
              return
            }
            data.error = null
            data.step = Math.min(data.step + 1, data.integrations.length)
          }
        } else {
          data.inProgress = false
          data.error = { message: errorMessage }
          return
        }
      }
    }

    data.inProgress = false
  }
}

