import { useCallback, useState, memo } from 'react'
import { Box, Stack, Tab, Tabs, Typography } from '@mui/material'
import SchoolIcon from '@mui/icons-material/School'
import type { Item } from '../../../electron/types'
import { ReviewView } from './ReviewView'
import { StudyView } from './StudyView'
import { TestToNotesView } from './TestToNotesView'
import { StudyHome } from './StudyHome'
import { LabsView } from './LabsView'
import { TalkView } from '../voice/TalkView'
import { STUDY_SECTIONS, loadStudyProject, saveStudyProject, type StudySection } from './sections'

export interface StudyTabProps {
  section: StudySection
  onSection: (section: StudySection) => void
  onOpenNote: (id: string) => void
  onNewDraft: (fields: Partial<Item>) => void
  /** A note to teach in Talk it through ("Teach me this", #418). */
  teachNoteId?: string | null
  onTeachStarted?: () => void
}

/**
 * The top-level Study tab (#260): exam prep from your own notes. Study home
 * (#262) comes first; Review, Quiz me on… and Import practice test follow.
 * One project picker is shared by every section and remembered across
 * section and tab switches (#262).
 */
export const StudyTab = memo(function StudyTab({ section, onSection, onOpenNote, onNewDraft, teachNoteId, onTeachStarted }: StudyTabProps) {
  const [project, setProjectState] = useState(loadStudyProject)
  const [weakSpots, setWeakSpots] = useState(false)
  const setProject = useCallback((next: string) => {
    setProjectState(next)
    saveStudyProject(next)
  }, [])
  const viewProps = { onOpenNote, onNewDraft, project, onProjectChange: setProject }
  return (
    <Box
      data-testid="study-tab"
      sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'auto' }}
    >
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: 'center',
          px: 2,
          pt: 0.5,
        }}>
        <SchoolIcon color="primary" fontSize="small" />
        <Typography variant="h6" component="h2" sx={{
          fontWeight: 600,
        }}>
          Study
        </Typography>
        <Typography variant="body2" noWrap sx={{
          color: 'text.secondary',
        }}>
          Exam prep from your own notes
        </Typography>
      </Stack>
      <Tabs
        value={section}
        onChange={(_e, v: StudySection) => onSection(v)}
        aria-label="Study sections"
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ px: 1, borderBottom: 1, borderColor: 'divider', minHeight: 40 }}
      >
        {STUDY_SECTIONS.map((s) => (
          <Tab
            key={s.id}
            value={s.id}
            label={s.label}
            id={`study-tab-${s.id}`}
            aria-controls={`study-panel-${s.id}`}
            sx={{ minHeight: 40, textTransform: 'none' }}
          />
        ))}
      </Tabs>
      <Box
        role="tabpanel"
        id={`study-panel-${section}`}
        aria-labelledby={`study-tab-${section}`}
        sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
      >
        {section === 'home' && (
          <StudyHome
            project={project}
            onProjectChange={setProject}
            onStartReview={() => {
              setWeakSpots(false)
              onSection('review')
            }}
            onWorkWeakSpots={() => {
              setWeakSpots(true)
              onSection('review')
            }}
            onOpenNote={onOpenNote}
          />
        )}
        {section === 'review' && <ReviewView {...viewProps} weakSpots={weakSpots} />}
        {section === 'talk' && (
          <TalkView
            project={project}
            onProjectChange={setProject}
            onOpenNote={onOpenNote}
            teachNoteId={teachNoteId}
            onTeachStarted={onTeachStarted}
          />
        )}
        {section === 'quiz' && <StudyView {...viewProps} />}
        {section === 'labs' && <LabsView project={project} onProjectChange={setProject} onOpenNote={onOpenNote} />}
        {section === 'import' && <TestToNotesView {...viewProps} />}
      </Box>
    </Box>
  )
})
