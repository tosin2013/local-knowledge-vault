import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Lab } from '../../electron/types'
import { LabsView } from '../../src/features/study/LabsView'
import { DocsSearchDialog } from '../../src/features/docs/DocsSearchDialog'
import { lkvMock, makeMcpServer } from './lkv'

const LAB: Lab = {
  id: 'lab_1',
  itemId: 'itm_lab',
  project: 'CKA',
  topic: 'Services',
  scenario: 'Your team needs a web app.',
  minutes: 20,
  examProduct: 'Kubernetes',
  examVersion: 'v1.33',
  createdAt: '2026-12-14T00:00:00.000Z',
  tasks: [
    {
      title: 'Create a deployment web with 3 replicas',
      hint: 'Use create deployment.',
      status: 'todo',
      check: { command: "kubectl get deploy web -o jsonpath='{.spec.replicas}'", expect: '3' },
      steps: [
        { text: 'kubectl create deployment web --image=nginx --replicas=3', sourceId: 'itm_dep', sourceTitle: 'Deployments' },
        { text: 'kubectl scale deployment web --replicas=5', sourceId: 'itm_doc', sourceTitle: 'Scale docs', noteVersion: 'v1.35' },
        { text: 'kubectl rollout status deployment/web', sourceId: null },
      ],
    },
    { title: 'Expose it', hint: '', status: 'todo', check: null, steps: [{ text: 'kubectl expose deployment web --port=80', sourceId: 'itm_dep', sourceTitle: 'Deployments' }] },
  ],
}

function setup() {
  const lkv = lkvMock()
  lkv.projects.list.mockResolvedValue([{ name: 'CKA', count: 3 }])
  lkv.projects.getSettings.mockResolvedValue({ name: 'CKA', examDate: null, multipleChoice: true, examProduct: 'Kubernetes', examVersion: 'v1.33' })
  return lkv
}

describe('Labs (#464)', () => {
  it('asks for a project first', () => {
    setup()
    render(<LabsView project="" onProjectChange={vi.fn()} />)
    expect(screen.getByText(/Pick a project to make a lab/)).toBeInTheDocument()
    expect(screen.getByText(/Vault never runs commands/)).toBeInTheDocument()
  })

  it('shows and saves the exam version', async () => {
    const lkv = setup()
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    const version = (await screen.findByLabelText('Exam version')) as HTMLInputElement
    await waitFor(() => expect(version.value).toBe('v1.33'))
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    fireEvent.change(version, { target: { value: '1.34' } })
    fireEvent.click(save)
    await waitFor(() => expect(lkv.projects.setExamVersion).toHaveBeenCalledWith('CKA', 'Kubernetes', '1.34'))
  })

  it('makes a lab with a topic, shows tasks, hints and cited solutions', async () => {
    const lkv = setup()
    lkv.labs.generate.mockResolvedValue({ lab: LAB })
    const onOpenNote = vi.fn()
    render(<LabsView project="CKA" onProjectChange={vi.fn()} onOpenNote={onOpenNote} />)
    fireEvent.change(screen.getByLabelText('Topic (optional)'), { target: { value: 'Services' } })
    fireEvent.click(screen.getByRole('button', { name: 'Make a lab' }))
    await screen.findByTestId('lab-open')
    expect(lkv.labs.generate).toHaveBeenCalledWith({ project: 'CKA', topic: 'Services' })
    expect(screen.getByText('Your team needs a web app.')).toBeInTheDocument()
    expect(screen.getByText('Kubernetes v1.33')).toBeInTheDocument()

    const task = screen.getByTestId('lab-task-0')
    expect(within(task).queryByText(/kubectl create deployment/)).toBeNull() // solution hidden until asked
    fireEvent.click(within(task).getByRole('button', { name: 'Show hint' }))
    expect(within(task).getByText('Use create deployment.')).toBeInTheDocument()
    fireEvent.click(within(task).getByRole('button', { name: 'Show solution' }))
    expect(within(task).getByText(/kubectl create deployment web/)).toBeInTheDocument()
    expect(within(task).getByText('Not in your notes')).toBeInTheDocument()
    expect(within(task).getByText('From v1.35 docs; your exam is v1.33')).toBeInTheDocument()
    fireEvent.click(within(task).getAllByText('Deployments')[0])
    expect(onOpenNote).toHaveBeenCalledWith('itm_dep')
    expect(within(screen.getByTestId('lab-task-1')).getByText(/No check for this task/)).toBeInTheDocument()
  })

  it('offers a doc search for a step not in the notes, with the exam product and version', async () => {
    const lkv = setup()
    lkv.mcp.listServers.mockResolvedValue([makeMcpServer('context7', { name: 'Context7', preset: 'context7', docsSearch: true, status: 'connected' })])
    lkv.labs.get.mockResolvedValue(LAB)
    lkv.labs.list.mockResolvedValue([{ id: 'lab_1', itemId: 'itm_lab', title: 'Lab: Services', topic: 'Services', project: 'CKA', createdAt: LAB.createdAt, done: 0, total: 2 }])
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    fireEvent.click(await screen.findByText('Lab: Services'))
    const task = await screen.findByTestId('lab-task-0')
    fireEvent.click(within(task).getByRole('button', { name: 'Show solution' }))
    fireEvent.click(await within(task).findByRole('button', { name: 'Search the docs' }))
    const product = (await screen.findByLabelText(/^Product/)) as HTMLInputElement
    const version = screen.getByLabelText(/^Version/) as HTMLInputElement
    expect(product.value).toBe('Kubernetes')
    expect(version.value).toBe('v1.33')
    expect((screen.getByLabelText(/What to look up/) as HTMLInputElement).value).toBe('kubectl rollout status deployment/web')
    expect(screen.getByText(/Change it to search a newer one/)).toBeInTheDocument()
  })

  it('checks pasted output and says what differs', async () => {
    const lkv = setup()
    lkv.labs.generate.mockResolvedValue({ lab: LAB })
    lkv.labs.check
      .mockResolvedValueOnce({ pass: false, say: 'Not yet: the output should contain “3”, and it doesn’t.', missing: ['3'], lab: LAB })
      .mockResolvedValueOnce({ pass: true, say: 'Done: the output shows what the task asked for.', missing: [], lab: { ...LAB, tasks: [{ ...LAB.tasks[0], status: 'done' }, LAB.tasks[1]] } })
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make a lab' }))
    const task = await screen.findByTestId('lab-task-0')
    const check = within(task).getByRole('button', { name: 'Check' })
    expect(check).toBeDisabled()
    fireEvent.change(within(task).getByLabelText('Output'), { target: { value: "'2'" } })
    fireEvent.click(check)
    expect(await within(task).findByText(/should contain “3”/)).toBeInTheDocument()
    expect(lkv.labs.check).toHaveBeenCalledWith({ labId: 'lab_1', taskIndex: 0, output: "'2'" })
    fireEvent.change(within(task).getByLabelText('Output'), { target: { value: "'3'" } })
    fireEvent.click(within(task).getByRole('button', { name: 'Check' }))
    expect(await within(screen.getByTestId('lab-task-0')).findByText('Done')).toBeInTheDocument()
  })

  it('sends a missed task back to Study', async () => {
    const lkv = setup()
    lkv.labs.generate.mockResolvedValue({ lab: LAB })
    lkv.labs.miss.mockResolvedValue({ cards: 2, lab: { ...LAB, tasks: [LAB.tasks[0], { ...LAB.tasks[1], status: 'missed' }] } })
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make a lab' }))
    const task = await screen.findByTestId('lab-task-1')
    fireEvent.click(within(task).getByRole('button', { name: 'I couldn’t do it' }))
    expect(await screen.findByText(/back in Study: 2 cards due now/)).toBeInTheDocument()
    expect(lkv.labs.miss).toHaveBeenCalledWith('lab_1', 1)
    expect(within(screen.getByTestId('lab-task-1')).getByText('Missed')).toBeInTheDocument()
  })

  it('shows why no lab was made', async () => {
    const lkv = setup()
    lkv.labs.generate.mockResolvedValue({ lab: null, offline: true, notice: 'No AI model answered, and your notes have no commands to practise yet.' })
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make a lab' }))
    expect(await screen.findByText(/no commands to practise yet/)).toBeInTheDocument()
  })

  it('runs the exam-pace timer', async () => {
    const lkv = setup()
    lkv.labs.generate.mockResolvedValue({ lab: LAB, notice: 'No AI model answered, so these tasks come straight from the commands in your notes.' })
    render(<LabsView project="CKA" onProjectChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Make a lab' }))
    expect(await screen.findByText(/come straight from the commands/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start 20-minute timer' }))
    expect(screen.getByText('20:00 left')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Stop timer' }))
    expect(screen.queryByText(/left$/)).toBeNull()
  })
})

describe('DocsSearchDialog exam version (#464)', () => {
  it('tells the user when the version differs from the exam', async () => {
    lkvMock().mcp.listServers.mockResolvedValue([makeMcpServer('context7', { name: 'Context7', preset: 'context7', docsSearch: true, status: 'connected' })])
    render(<DocsSearchDialog open onClose={vi.fn()} initialProduct="Kubernetes" examVersion="v1.33" />)
    const version = (await screen.findByLabelText(/^Version/)) as HTMLInputElement
    fireEvent.change(version, { target: { value: 'v1.35' } })
    expect(screen.getByText('Your exam is v1.33.')).toBeInTheDocument()
  })
})
