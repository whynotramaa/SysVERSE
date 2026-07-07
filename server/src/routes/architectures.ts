import { Router, Response } from 'express';
import { Architecture } from '../models/Architecture';
import { authenticateToken, AuthRequest } from '../middleware/auth';

const router = Router();

// Apply auth middleware to all routes
router.use(authenticateToken);

// GET /api/architectures (List user's architectures)
router.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    // Select only metadata fields, not the heavy nodes/edges
    const list = await Architecture.find({ userId })
      .select('title createdAt updatedAt')
      .sort({ updatedAt: -1 });

    return res.json(list);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Server error listing architectures.' });
  }
});

// POST /api/architectures (Create new architecture)
router.post('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const { title, nodes, edges } = req.body;

    const newArchitecture = new Architecture({
      userId,
      title: title || 'Untitled',
      nodes: nodes || [],
      edges: edges || [],
    });

    await newArchitecture.save();
    return res.status(201).json(newArchitecture);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Server error creating architecture.' });
  }
});

// GET /api/architectures/:id (Load one)
router.get('/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const architecture = await Architecture.findById(req.params.id);

    if (!architecture) {
      return res.status(404).json({ error: 'Architecture not found.' });
    }

    if (architecture.userId.toString() !== userId) {
      return res.status(403).json({ error: 'Forbidden. You do not own this architecture.' });
    }

    return res.json(architecture);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Server error loading architecture.' });
  }
});

// PUT /api/architectures/:id (Save/overwrite)
router.put('/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const architecture = await Architecture.findById(req.params.id);

    if (!architecture) {
      return res.status(404).json({ error: 'Architecture not found.' });
    }

    if (architecture.userId.toString() !== userId) {
      return res.status(403).json({ error: 'Forbidden. You do not own this architecture.' });
    }

    const { title, nodes, edges } = req.body;

    if (title !== undefined) architecture.title = title;
    if (nodes !== undefined) architecture.nodes = nodes;
    if (edges !== undefined) architecture.edges = edges;

    await architecture.save();
    return res.json(architecture);
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Server error updating architecture.' });
  }
});

// DELETE /api/architectures/:id (Delete)
router.delete('/:id', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });

    const architecture = await Architecture.findById(req.params.id);

    if (!architecture) {
      return res.status(404).json({ error: 'Architecture not found.' });
    }

    if (architecture.userId.toString() !== userId) {
      return res.status(403).json({ error: 'Forbidden. You do not own this architecture.' });
    }

    await Architecture.deleteOne({ _id: req.params.id });
    return res.json({ message: 'Architecture deleted successfully.' });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Server error deleting architecture.' });
  }
});

export default router;
