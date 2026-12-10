import Alpine from 'alpinejs'
import { getEventsStats, getExternalRequestsStats, getIntegrations, getOrderStats } from './api-client'
import moment from 'moment'
import { createTimeSeries } from './common/chart-utils'
import { PROVIDERS_CONFIG } from './constants/providers-config'
import { navigateTo } from './common/utils'
import { DATE_FORMAT } from './constants/date-format'
import { dateRangePresets } from './common/date-utils'

const ORDER_STATS_TTL_MS = 60 * 1000
const orderStatsCache = new Map()

// The "Orders created" chart and the "Orders Posted" card share one countByProvider request per range.
const getOrdersCountByProvider = (startDate, endDate) => {
  const now = Date.now()
  orderStatsCache.forEach((entry, key) => {
    if (now - entry.at >= ORDER_STATS_TTL_MS) orderStatsCache.delete(key)
  })
  const key = `${startDate}|${endDate}`
  let entry = orderStatsCache.get(key)
  if (entry === undefined) {
    entry = { promise: getOrderStats('countByProvider', { startDate, endDate }), at: now }
    orderStatsCache.set(key, entry)
    entry.promise.catch(() => orderStatsCache.get(key) === entry && orderStatsCache.delete(key))
  }
  // createTimeSeries mutates rows, so each caller gets its own copy.
  return entry.promise.then((rows) => rows.map((row) => ({ ...row })))
}

export const dashboard = () => {
  return {
    stats: {
      integrations_running: '-',
      orders_created_today: '-',
      reports_updated_today: '-',
      provider_errors_today: '-'
    },
    charts: {
      provider_api_errors: {
        async series(startDate, endDate, granularity) {
          const externalRequests = await getExternalRequestsStats(startDate, endDate)
          return createTimeSeries(externalRequests, startDate, endDate, {
            series: PROVIDERS_CONFIG,
            grouping: 'provider',
            granularity
          })
        },
        options: {
          chart: {
            stacked: true,
            events: {
              dataPointSelection: function (event, chartContext, opts) {
                const provider = opts.w.config.series[opts.seriesIndex].id
                const date = moment.utc(opts.w.config.series[opts.seriesIndex].data[opts.dataPointIndex].x)
                navigateTo(`/external-requests?provider=${provider}&date=${date.format(DATE_FORMAT)}&status=4xx,5xx`)
              },
              dataPointMouseEnter: function (event) {
                event.target.style.cursor = 'pointer'
              }
            }
          },
          colors: [function ({ value, seriesIndex, w }) {
            return PROVIDERS_CONFIG[seriesIndex].color
          }],
          xaxis: {
            type: 'datetime',
            labels: {
              datetimeFormatter: {
                year: 'yyyy',
                month: 'dd MMM',
                day: 'dd MMM',
                hour: 'htt'
              }
            }
          }
        }
      },
      events: {
        async series(startDate, endDate, granularity) {
          const orderCreatedEvents = await getOrdersCountByProvider(startDate, endDate)
          return createTimeSeries(orderCreatedEvents, startDate, endDate, {
            series: PROVIDERS_CONFIG,
            grouping: 'provider',
            granularity
          })
        },
        options: {
          chart: {
            stacked: true
          },
          colors: [function ({ value, seriesIndex, w }) {
            return PROVIDERS_CONFIG[seriesIndex].color
          }],
          dataLabels: {
            enabled: true
          },
          xaxis: {
            type: 'datetime',
            labels: {
              datetimeFormatter: {
                year: 'yyyy',
                month: 'dd MMM',
                day: 'dd MMM',
                hour: 'htt'
              }
            }
          }
        }
      }
    },

    async init() {
      Alpine.store('title').set('Dashboard')
      // Cards use the chart's "today" range so the orders count reuses the chart's request.
      const { startDate, endDate } = dateRangePresets('today')
      const [runningIntegrations, todayOrders, todayReportEvents, todayExternalRequests] = await Promise.all([
        getIntegrations({ statuses: ['RUNNING'] }, 1, 1),
        getOrdersCountByProvider(startDate, endDate),
        getEventsStats(['report:updated'], startDate, endDate, ['type']),
        getExternalRequestsStats(startDate, endDate)
      ])
      this.stats.integrations_running = runningIntegrations.total
      this.stats.orders_created_today = todayOrders.reduce((acc, s) => acc + s.count, 0)
      this.stats.reports_updated_today = todayReportEvents.find((s) => s.type === 'report:updated')?.count || 0
      this.stats.provider_errors_today = todayExternalRequests.reduce((acc, s) => acc + s.count, 0)
    }
  }
}
