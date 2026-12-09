import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { App as AntApp, Form } from 'antd'
import { ApiError } from '../api/client'
import { useListSearch } from '../hooks/useListSearch'
import { useMutation } from '../hooks/useMutation'
import { toCategoryInput, toFormValues } from '../features/administration/course-categories/mappers'

const wrapper = ({ children }: { children: ReactNode }) => <AntApp>{children}</AntApp>

describe('useListSearch', () => {
  const rows = [
    { name: 'Safety', code: 'A3', type: 'Org' },
    { name: 'Finance', code: null, type: 'Fn' },
  ]
  const options = {
    searchIn: (r: (typeof rows)[number]) => [r.name, r.code],
    initialFilter: 'All' as 'All' | 'Org' | 'Fn',
    matchesFilter: (r: (typeof rows)[number], f: 'All' | 'Org' | 'Fn') => f === 'All' || r.type === f,
  }

  it('searches any of the given texts, ignoring case and spaces, and applies the filter', () => {
    const { result } = renderHook(() => useListSearch(rows, options))
    expect(result.current.visible).toHaveLength(2)
    act(() => result.current.setQuery('  a3 '))
    expect(result.current.visible.map((r) => r.name)).toEqual(['Safety'])
    act(() => { result.current.setQuery(''); result.current.setFilter('Fn') })
    expect(result.current.visible.map((r) => r.name)).toEqual(['Finance'])
  })
})

describe('useMutation', () => {
  it('returns the result, runs onSuccess and is busy only while running', async () => {
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useMutation(async (n: number) => n * 2, { onSuccess }), { wrapper })
    let out: number | undefined
    await act(async () => { out = await result.current.run(21) })
    expect(out).toBe(42)
    expect(onSuccess).toHaveBeenCalledWith(42)
    expect(result.current.busy).toBe(false)
  })

  it('never throws: a failure resolves to undefined, and 422 field errors go onto the form', async () => {
    const { result } = renderHook(
      () => {
        const [form] = Form.useForm()
        const save = useMutation(async () => { throw new ApiError('bad', 422, { name: 'Name is taken' }) }, { form })
        return { form, save }
      },
      { wrapper },
    )
    const setFields = vi.spyOn(result.current.form, 'setFields')
    let out: unknown = 'not run'
    await act(async () => { out = await result.current.save.run() })
    expect(out).toBeUndefined()
    expect(setFields).toHaveBeenCalledWith([{ name: 'name', errors: ['Name is taken'] }])
  })
})

describe('course category mappers', () => {
  it('trims texts and sends an empty optional text as null', () => {
    expect(toCategoryInput({ name: '  Safety ', type: 'Role-based', code: ' ', description: ' Fire ', active: true }))
      .toEqual({ name: 'Safety', type: 'Role-based', code: null, description: 'Fire' })
  })

  it('starts a new category as active, and an existing one from its values', () => {
    expect(toFormValues(null)).toEqual({ active: true })
    expect(toFormValues({ id: 1, name: 'A', type: 'Role-based', code: null, description: null, status: 'Inactive', courseCount: 0 }))
      .toEqual({ name: 'A', type: 'Role-based', code: '', description: '', active: false })
  })
})
