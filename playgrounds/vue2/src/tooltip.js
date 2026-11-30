import { IxLineChart } from '@idux/charts'

export default {
  render() {
    const h = this.$createElement
    return h('main', { style: { minHeight: '1800px', paddingTop: '30px' } }, [
      h('button', { on: { click: () => this.$refs.card.requestFullscreen() } }, 'Fullscreen'),
      h(
        'section',
        {
          ref: 'card',
          attrs: { id: 'tooltip-card' },
          style: {
            width: '440px',
            height: '190px',
            overflow: 'hidden',
            transform: 'translate(30px,0)',
            background: 'white',
          },
        },
        [
          h('h3', { style: { margin: 0, height: '40px' } }, 'Vue 2 small card'),
          h(IxLineChart, {
            style: { height: '150px' },
            attrs: {
              categories: ['A', 'B', 'C'],
              legend: { show: false },
              animation: false,
              series: Array.from({ length: 4 }, (_, i) => ({
                name: `Series ${i}`,
                data: [i + 3, i + 10, i + 5],
              })),
            },
            on: {
              ready: chart => {
                window.tooltipChart = chart
              },
            },
          }),
        ],
      ),
    ])
  },
}
