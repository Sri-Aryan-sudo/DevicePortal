const pool = require('../config/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

const JWT_SECRET = config.JWT_SECRET;
const JWT_EXPIRES_IN = config.JWT_EXPIRES_IN;

// Login endpoint
const login = async (req, res) => {
  try {
    const { identifier, password } = req.body; // ✅ FIXED: correct spelling

    // Validate input
    if (!identifier || !password) {
      return res.status(400).json({ 
        error: 'NTID/Email and password are required' 
      });
    }

    // Find user by NTID or email - ✅ FIXED: using user_id not id
    const userQuery = `
      SELECT user_id, ntid, email, password_hash, role, full_name, team_name, is_active
      FROM users 
      WHERE (LOWER(ntid) = LOWER($1) OR LOWER(email) = LOWER($1))
      AND is_active = true
    `;
    
    const result = await pool.query(userQuery, [identifier]);

    if (result.rows.length === 0) {
      return res.status(401).json({ 
        error: 'Invalid credentials' 
      });
    }

    const user = result.rows[0];

    // Verify password
    const passwordMatch = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatch) {
      return res.status(401).json({ 
        error: 'Invalid credentials' 
      });
    }

    // Update last login timestamp - ✅ FIXED: using user_id
    await pool.query(
      'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE user_id = $1',
      [user.user_id]
    );

    // Generate JWT token - ✅ FIXED: using user_id
    const token = jwt.sign(
      {
        userId: user.user_id,
        ntid: user.ntid,
        email: user.email,
        role: user.role,
        fullName: user.full_name
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // Return success response - ✅ FIXED: using user_id
    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        userId: user.user_id,
        ntid: user.ntid,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        teamName: user.team_name
      }
    });

  } catch (error) {
    console.error('Login error:', error.message);
    res.status(500).json({ 
      error: 'Login failed. Please try again.' 
    });
  }
};

// Verify token endpoint
const verifyToken = async (req, res) => {
  try {
    // Token already verified by middleware, user info in req.user
    const { userId } = req.user;

    // Fetch fresh user data from database - ✅ FIXED: using user_id
    const result = await pool.query(
      `SELECT user_id, ntid, email, role, full_name, team_name, is_active 
       FROM users 
       WHERE user_id = $1 AND is_active = true`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ 
        error: 'User not found or inactive' 
      });
    }

    const user = result.rows[0];

    res.json({
      success: true,
      user: {
        userId: user.user_id,
        ntid: user.ntid,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        teamName: user.team_name
      }
    });

  } catch (error) {
    console.error('Token verification error:', error.message);
    res.status(500).json({ 
      error: 'Failed to verify token' 
    });
  }
};

// Logout endpoint (optional - mainly for audit logging)
const logout = async (req, res) => {
  try {
    // In JWT, logout is mainly handled client-side by removing the token
    // But we can log it for audit purposes
    const { userId } = req.user;



    res.json({
      success: true,
      message: 'Logged out successfully'
    });

  } catch (error) {
    console.error('Logout error:', error.message);
    res.status(500).json({ 
      error: 'Logout failed' 
    });
  }
};

// Get current user profile
const getCurrentUser = async (req, res) => {
  try {
    const { userId } = req.user;

    // ✅ FIXED: using user_id
    const result = await pool.query(
      `SELECT user_id, ntid, email, role, full_name, team_name, last_login, created_at 
       FROM users 
       WHERE user_id = $1 AND is_active = true`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ 
        error: 'User not found' 
      });
    }

    const user = result.rows[0];

    res.json({
      success: true,
      user: {
        userId: user.user_id,
        ntid: user.ntid,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        teamName: user.team_name,
        lastLogin: user.last_login,
        memberSince: user.created_at
      }
    });

  } catch (error) {
    console.error('Get current user error:', error.message);
    res.status(500).json({ 
      error: 'Failed to fetch user profile' 
    });
  }
};

// Create new user (ADMIN only)
const createUser = async (req, res) => {
  try {
    const { ntid, email, password, role, fullName, teamName } = req.body;

    // Validate required fields
    if (!ntid || !email || !password || !role) {
      return res.status(400).json({ 
        error: 'NTID, email, password, and role are required' 
      });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ 
        error: 'Invalid email format' 
      });
    }

    // Validate role
    const validRoles = ['ADMIN', 'POC', 'VIEWER'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({ 
        error: 'Invalid role. Must be ADMIN, POC, or VIEWER' 
      });
    }

    // Validate password strength (minimum 8 characters)
    if (password.length < 8) {
      return res.status(400).json({ 
        error: 'Password must be at least 8 characters long' 
      });
    }

    // Check if NTID already exists
    const ntidCheck = await pool.query(
      'SELECT user_id FROM users WHERE LOWER(ntid) = LOWER($1)',
      [ntid]
    );

    if (ntidCheck.rows.length > 0) {
      return res.status(409).json({ 
        error: 'NTID already exists' 
      });
    }

    // Check if email already exists
    const emailCheck = await pool.query(
      'SELECT user_id FROM users WHERE LOWER(email) = LOWER($1)',
      [email]
    );

    if (emailCheck.rows.length > 0) {
      return res.status(409).json({ 
        error: 'Email already exists' 
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, config.BCRYPT_ROUNDS);

    // Insert new user
    const insertQuery = `
      INSERT INTO users (ntid, email, password_hash, role, full_name, team_name, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, true)
      RETURNING user_id, ntid, email, role, full_name, team_name, is_active, created_at
    `;

    const result = await pool.query(insertQuery, [
      ntid,
      email,
      passwordHash,
      role,
      fullName || null,
      teamName || null
    ]);

    const newUser = result.rows[0];

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      user: {
        userId: newUser.user_id,
        ntid: newUser.ntid,
        email: newUser.email,
        role: newUser.role,
        fullName: newUser.full_name,
        teamName: newUser.team_name,
        isActive: newUser.is_active,
        createdAt: newUser.created_at
      }
    });



  } catch (error) {
    console.error('Create user error:', error.message);
    res.status(500).json({ 
      error: 'Failed to create user' 
    });
  }
};

// Get all users (ADMIN only)
const getAllUsers = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT user_id, ntid, email, role, full_name, team_name, is_active, last_login, created_at
      FROM users
      ORDER BY created_at DESC
    `);

    res.json({
      success: true,
      users: result.rows.map(user => ({
        userId: user.user_id,
        ntid: user.ntid,
        email: user.email,
        role: user.role,
        fullName: user.full_name,
        teamName: user.team_name,
        isActive: user.is_active,
        lastLogin: user.last_login,
        createdAt: user.created_at
      }))
    });

  } catch (error) {
    console.error('Get all users error:', error.message);
    res.status(500).json({ 
      error: 'Failed to fetch users' 
    });
  }
};

// Permanently delete a user (ADMIN only)
const deleteUser = async (req, res) => {
  try {
    const targetId = Number(req.params.userId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user id' });
    }

    if (targetId === req.user.userId) {
      return res.status(400).json({ error: 'You cannot delete your own account' });
    }

    const target = await pool.query(
      'SELECT role, is_active FROM users WHERE user_id = $1',
      [targetId]
    );

    if (target.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (target.rows[0].role === 'ADMIN' && target.rows[0].is_active) {
      const admins = await pool.query(
        "SELECT COUNT(*)::int AS count FROM users WHERE role = 'ADMIN' AND is_active = true"
      );
      if (admins.rows[0].count <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last active admin' });
      }
    }

    await pool.query('DELETE FROM users WHERE user_id = $1', [targetId]);

    res.json({
      success: true,
      message: 'User deleted successfully'
    });

  } catch (error) {
    console.error('Delete user error:', error.message);
    res.status(500).json({ 
      error: 'Failed to delete user' 
    });
  }
};

// Set a new password for a user (ADMIN only)
const resetUserPassword = async (req, res) => {
  try {
    const targetId = Number(req.params.userId);
    const { newPassword } = req.body;

    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Invalid user id' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ 
        error: 'Password must be at least 8 characters long' 
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, config.BCRYPT_ROUNDS);

    const result = await pool.query(
      'UPDATE users SET password_hash = $1 WHERE user_id = $2 RETURNING user_id',
      [passwordHash, targetId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({
      success: true,
      message: 'Password updated successfully'
    });

  } catch (error) {
    console.error('Reset password error:', error.message);
    res.status(500).json({ 
      error: 'Failed to update password' 
    });
  }
};

module.exports = {
  login,
  verifyToken,
  logout,
  getCurrentUser,
  createUser,
  getAllUsers,
  deleteUser,
  resetUserPassword
};
