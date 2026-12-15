<?php
require_once __DIR__ . '/../api/security.php';
if (empty($_SESSION['is_logged_in']) || ($_SESSION['user_role'] ?? '') === 'guest') {
    header('Content-Type: text/html; charset=utf-8');
    header('Location: index.html');
    exit;
}
require_once __DIR__ . '/../api/db_connect.php';
$actor = require_user();
require_role($actor, ['admin']);
header('Content-Type: text/html; charset=utf-8');
$adminName = htmlspecialchars((string)($actor['name'] ?? 'Administrator'), ENT_QUOTES, 'UTF-8');
$adminInitial = htmlspecialchars(strtoupper(substr((string)($actor['name'] ?? 'A'), 0, 1)), ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="en">
<head>
<script src="../js/safe-render.js?v=20261118d"></script>
    <meta name="app-root" content="../">
    <script src="../js/api-client.js"></script>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Admin Console | MEDeLIFE</title>
    <link rel="icon" type="image/svg+xml" href="../favicon.svg">
    <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css">
    <link rel="stylesheet" href="../css/site-foundation.css?v=20261118a">
    <link rel="stylesheet" href="dashboard.css?v=20261118a">
    <script>
        if (localStorage.getItem('darkMode') === 'true') {
            document.addEventListener('DOMContentLoaded', () => document.body.classList.add('dark-mode'));
        }
    </script>
</head>
<body>
    <a class="site-skip-link" href="#main-content">Skip to content</a>

    <div id="toast-container" aria-live="polite"></div>
    <div id="sidebarOverlay" class="sidebar-overlay" onclick="toggleAdminSidebar()"></div>

    <div class="dashboard-wrapper">
        <aside class="sidebar" id="adminSidebar" aria-label="Admin navigation">
            <div class="brand" onclick="activateSection('section-dashboard')">
                <svg class="brand-mark" width="28" height="28" viewBox="0 0 40 40" aria-hidden="true">
                    <path d="M 13 7 A 4 4 0 0 1 17 3 H 22 A 4 4 0 0 1 26 7 V 8.2 C 26 11.3 23.9 13.6 21.1 13.6 A 6.5 6.5 0 1 0 26.4 18.9 Q 26.7 18.5 27.6 18.5 H 33.2 A 3.8 3.8 0 0 1 37 22.3 V 23.2 A 3.8 3.8 0 0 1 33.2 27 H 27 V 33 A 4 4 0 0 1 23 37 H 17 A 4 4 0 0 1 13 33 V 27 H 7 A 4 4 0 0 1 3 23 V 17 A 4 4 0 0 1 7 13 H 13 V 7 Z" fill="#c43b35" />
                    <circle cx="20" cy="20" r="3.1" fill="#258354" />
                    <path d="M 20 20 L 27.5 12.5" fill="none" stroke="#258354" stroke-width="3" stroke-linecap="round" />
                    <path d="M 25.5 10.2 C 25.5 6.5 28.5 3.5 32.2 3.5 H 35.5 A 1.5 1.5 0 0 1 37 5 V 8.3 C 37 12 34 15 30.3 15 H 27 A 1.5 1.5 0 0 1 25.5 13.5 Z" fill="#258354" />
                </svg>
                <span class="brand-wordmark"><span class="brand-med">MED</span><span class="brand-e">e</span><span class="brand-life">LIFE</span></span>
                <span class="brand-sub">Admin</span>
                <button type="button" class="mobile-drawer-close" aria-label="Close navigation menu" onclick="event.stopPropagation(); toggleAdminSidebar();">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>

            <ul class="nav-links">
                <li class="nav-category">Overview</li>
                <li class="active" data-target="section-dashboard"><a><i class="fas fa-chart-line" aria-hidden="true"></i> Dashboard</a></li>

                <li class="nav-category">Operations</li>
                <li data-target="section-verifications">
                    <a><i class="fas fa-check-circle" aria-hidden="true"></i> Verification Center</a>
                    <span class="nav-count-pill" id="badge-verify-count" style="display: none;">0</span>
                </li>
                <li data-target="section-moderation">
                    <a><i class="fas fa-flag" aria-hidden="true"></i> Community Moderation</a>
                    <span class="nav-count-pill" id="badge-reports-count" style="display: none;">0</span>
                </li>
                <li data-target="section-appointments"><a><i class="fas fa-calendar-check" aria-hidden="true"></i> Appointments &amp; QR</a></li>

                <li class="nav-category">Directories</li>
                <li data-target="section-users"><a><i class="fas fa-users" aria-hidden="true"></i> All Users</a></li>
                <li data-target="section-doctors"><a><i class="fas fa-user-md" aria-hidden="true"></i> Doctors</a></li>
                <li data-target="section-pharmacies"><a><i class="fas fa-clinic-medical" aria-hidden="true"></i> Pharmacies</a></li>

                <li class="nav-category">Care &amp; Security</li>
                <li data-target="section-family-angel"><a><i class="fas fa-user-shield" aria-hidden="true"></i> Family &amp; Angel</a></li>
                <li data-target="section-rx-shares"><a><i class="fas fa-barcode" aria-hidden="true"></i> Rx Shares</a></li>
                <li data-target="section-logs"><a><i class="fas fa-history" aria-hidden="true"></i> System Logs</a></li>
            </ul>

            <div class="sidebar-footer">
                <div class="admin-mini-card">
                    <div class="admin-avatar-mark" aria-hidden="true"><?php echo $adminInitial; ?></div>
                    <div class="admin-mini-meta">
                        <h4><?php echo $adminName; ?></h4>
                        <p>System Administrator</p>
                    </div>
                </div>
                <div class="sidebar-footer-actions">
                    <button type="button" class="btn-ghost" id="darkModeToggleBtn" onclick="toggleAdminTheme()">
                        <i class="fas fa-moon" aria-hidden="true"></i> Theme
                    </button>
                    <button type="button" class="btn-ghost" onclick="adminLogout()">
                        <i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign Out
                    </button>
                </div>
            </div>
        </aside>

        <main class="main-content" id="main-content" tabindex="-1">
            <header class="top-bar">
                <div class="top-bar-left">
                    <button type="button" class="mobile-menu-btn" aria-label="Toggle menu" onclick="toggleAdminSidebar()">
                        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 4h14M2 9h14M2 14h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                    </button>
                    <div>
                        <h1>Overview Analytics</h1>
                        <p class="top-bar-subtitle" id="pageSubtitle">Platform health, verification queues, and clinical governance</p>
                    </div>
                </div>
                <div class="top-bar-actions">
                    <button type="button" class="btn-secondary" id="refreshViewBtn" onclick="refreshCurrentSection()">
                        <i class="fas fa-sync-alt" aria-hidden="true"></i> Refresh
                    </button>
                    <div class="admin-profile">
                        <button type="button" class="btn-action" id="admin-logout-btn" onclick="adminLogout()">Sign Out</button>
                    </div>
                </div>
            </header>

            <!-- OVERVIEW -->
            <div id="section-dashboard" class="content-section active">
                <section class="kpi-grid">
                    <div class="kpi-card">
                        <span class="kpi-label">Appointments Today</span>
                        <div class="kpi-value" id="kpi-appointments">0</div>
                        <span class="kpi-meta" id="kpi-appointments-meta">Total platform: 0</span>
                    </div>
                    <div class="kpi-card">
                        <span class="kpi-label">Total Users</span>
                        <div class="kpi-value" id="kpi-users">0</div>
                        <span class="kpi-meta" id="kpi-users-meta">Verified providers: 0</span>
                    </div>
                    <div class="kpi-card">
                        <span class="kpi-label">Secured Documents</span>
                        <div class="kpi-value" id="kpi-secured">0</div>
                        <span class="kpi-meta" id="kpi-secured-meta">Clinical access events: 0</span>
                    </div>
                    <div class="kpi-card alert-card">
                        <span class="kpi-label">Pending Emergencies</span>
                        <div class="kpi-value" id="kpi-emergencies">0</div>
                        <span class="kpi-meta" id="kpi-queues-meta">Verifications: 0 | Reports: 0</span>
                    </div>
                </section>

                <section class="snapshot-strip" aria-label="Feature activity snapshot">
                    <div class="snapshot-item" onclick="activateSection('section-appointments')">
                        <div>
                            <small>QR Walk-ins</small>
                            <strong id="snap-qr-walkins">0</strong>
                        </div>
                        <i class="fas fa-qrcode" aria-hidden="true"></i>
                    </div>
                    <div class="snapshot-item" onclick="activateSection('section-family-angel')">
                        <div>
                            <small>Active Family Links</small>
                            <strong id="snap-family-links">0</strong>
                        </div>
                        <i class="fas fa-users" aria-hidden="true"></i>
                    </div>
                    <div class="snapshot-item" onclick="activateSection('section-rx-shares')">
                        <div>
                            <small>Active Rx Shares</small>
                            <strong id="snap-rx-shares">0</strong>
                        </div>
                        <i class="fas fa-barcode" aria-hidden="true"></i>
                    </div>
                    <div class="snapshot-item" onclick="activateSection('section-moderation')">
                        <div>
                            <small>Community Posts</small>
                            <strong id="snap-community-posts">0</strong>
                        </div>
                        <i class="fas fa-comments" aria-hidden="true"></i>
                    </div>
                </section>

                <section class="charts-grid">
                    <div class="chart-container">
                        <div class="chart-header">
                            <h3>Document Uploads by Category</h3>
                            <span class="chart-sub" id="chart-docs-total">0 documents</span>
                        </div>
                        <div id="documentChartBars" class="svg-chart-wrap">
                            <p class="empty-panel">Loading breakdown...</p>
                        </div>
                    </div>
                    <div class="chart-container">
                        <div class="chart-header">
                            <h3>Appointment Conversion Funnel</h3>
                            <span class="chart-sub" id="chart-appts-total">Today</span>
                        </div>
                        <div id="appointmentChartBars" class="svg-chart-wrap">
                            <p class="empty-panel">Loading funnel...</p>
                        </div>
                    </div>
                </section>
            </div>

            <!-- VERIFICATION CENTER -->
            <div id="section-verifications" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Verification Center</h2>
                        <p class="muted-subtitle">Review identity, medical council, pharmacy, and clinic registration submissions across all roles.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-verify-role" class="search-input" onchange="applyVerificationFilter()">
                            <option value="all">All Roles</option>
                            <option value="clinic">Clinic</option>
                            <option value="doctor">Doctor</option>
                            <option value="pharmacy">Pharmacy</option>
                            <option value="patient">Patient</option>
                        </select>
                        <input type="text" class="search-input" id="search-verifications" placeholder="Search name, UID, or license...">
                    </div>
                </div>
                <div class="inner-tabs" role="tablist" aria-label="Verification status filter">
                    <button type="button" class="inner-tab active" data-verify-status="pending" onclick="switchVerificationTab('pending', this)">Pending Queue</button>
                    <button type="button" class="inner-tab" data-verify-status="approved" onclick="switchVerificationTab('approved', this)">Approved</button>
                    <button type="button" class="inner-tab" data-verify-status="rejected" onclick="switchVerificationTab('rejected', this)">Rejected</button>
                    <button type="button" class="inner-tab" data-verify-status="all" onclick="switchVerificationTab('all', this)">All Submissions</button>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>Date</th>
                                <th>UID</th>
                                <th>Account</th>
                                <th>Role &amp; Credentials</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="master-verify-table">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading verification queue...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- COMMUNITY MODERATION -->
            <div id="section-moderation" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Community Moderation</h2>
                        <p class="muted-subtitle">Inspect flagged reports, remove policy-violating posts, or restore cleared discussions.</p>
                    </div>
                    <div class="filter-controls">
                        <input type="text" class="search-input" id="search-moderation" placeholder="Search title, author, or reason...">
                    </div>
                </div>
                <div class="inner-tabs" role="tablist" aria-label="Moderation view tabs">
                    <button type="button" class="inner-tab active" data-mod-tab="pending" onclick="switchModerationTab('pending', this)">Pending Reports</button>
                    <button type="button" class="inner-tab" data-mod-tab="resolved" onclick="switchModerationTab('resolved', this)">Resolved History</button>
                    <button type="button" class="inner-tab" data-mod-tab="posts" onclick="switchModerationTab('posts', this)">All Posts</button>
                </div>
                <div id="moderation-content-list" class="stack-list">
                    <p class="empty-panel">Loading moderation queue...</p>
                </div>
            </div>

            <!-- APPOINTMENTS & QR -->
            <div id="section-appointments" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Appointments &amp; QR Walk-ins</h2>
                        <p class="muted-subtitle">Monitor standard directory bookings and doctor QR walk-in registrations across the platform.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-appt-status" class="search-input">
                            <option value="all">All Statuses</option>
                            <option value="pending">Pending</option>
                            <option value="accepted">Accepted</option>
                            <option value="declined">Declined</option>
                        </select>
                        <select id="filter-appt-channel" class="search-input">
                            <option value="all">All Channels</option>
                            <option value="qr">QR Walk-in</option>
                            <option value="standard">Standard Booking</option>
                        </select>
                        <input type="text" class="search-input" id="search-appointments" placeholder="Search patient or doctor...">
                    </div>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>ID / Channel</th>
                                <th>Patient</th>
                                <th>Doctor</th>
                                <th>Schedule</th>
                                <th>Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="appointments-table-body">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading appointments...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- ALL USERS -->
            <div id="section-users" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>All Users Management</h2>
                        <p class="muted-subtitle">Search every account, inspect profiles, enforce disciplinary actions, or reset passwords.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-role" class="search-input">
                            <option value="all">All Roles</option>
                            <option value="patient">Patient</option>
                            <option value="doctor">Doctor</option>
                            <option value="pharmacy">Pharmacy</option>
                            <option value="admin">Admin</option>
                        </select>
                        <select id="filter-status" class="search-input">
                            <option value="all">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="restricted">Restricted</option>
                            <option value="suspended">Suspended</option>
                            <option value="banned">Banned</option>
                        </select>
                        <input type="text" class="search-input" id="search-all-users" placeholder="Search name, email, or UID...">
                    </div>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>UID</th>
                                <th>Name</th>
                                <th>Email</th>
                                <th>Role</th>
                                <th>Account Status</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody id="all-users-table-body">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading users...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- DOCTORS -->
            <div id="section-doctors" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Doctor Management Directory</h2>
                        <p class="muted-subtitle">Verify clinician credentials, inspect booking volume, or manage account access.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-doctor-verify" class="search-input">
                            <option value="all">All Verification States</option>
                            <option value="verified">Verified</option>
                            <option value="pending">Pending</option>
                            <option value="rejected">Rejected</option>
                            <option value="unverified">Unverified</option>
                        </select>
                        <input type="text" class="search-input" id="search-all-doctors" placeholder="Search name, specialty, or Reg #...">
                    </div>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>UID</th>
                                <th>Doctor &amp; Specialty</th>
                                <th>Contact &amp; Reg #</th>
                                <th>Verification</th>
                                <th>Account Status</th>
                                <th>Manage</th>
                            </tr>
                        </thead>
                        <tbody id="all-doctors-table-body">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading doctors...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- PHARMACIES -->
            <div id="section-pharmacies" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Pharmacy Directory</h2>
                        <p class="muted-subtitle">Manage registered pharmacies, establishment profiles, license verification, and active Rx shares.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-pharmacy-verify" class="search-input">
                            <option value="all">All Verification States</option>
                            <option value="verified">Verified</option>
                            <option value="pending">Pending</option>
                            <option value="rejected">Rejected</option>
                            <option value="unverified">Unverified</option>
                        </select>
                        <input type="text" class="search-input" id="search-all-pharmacies" placeholder="Search pharmacies, location, or Reg #...">
                    </div>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>UID</th>
                                <th>Pharmacy &amp; Location</th>
                                <th>Contact &amp; Reg #</th>
                                <th>Verification</th>
                                <th>Account Status</th>
                                <th>Manage</th>
                            </tr>
                        </thead>
                        <tbody id="all-pharmacies-table-body">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading pharmacies...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- FAMILY & ANGEL PROTOCOL -->
            <div id="section-family-angel" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Family &amp; Angel Protocol Oversight</h2>
                        <p class="muted-subtitle">Audit family caregiver permissions, Angel links, and resolve pending emergency access requests.</p>
                    </div>
                    <div class="filter-controls">
                        <input type="text" class="search-input" id="search-family-angel" placeholder="Search patient, caregiver, or doctor...">
                    </div>
                </div>
                <div class="inner-tabs" role="tablist" aria-label="Care oversight tabs">
                    <button type="button" class="inner-tab active" data-fa-tab="family" onclick="switchFamilyAngelTab('family', this)">Family Connections</button>
                    <button type="button" class="inner-tab" data-fa-tab="angel" onclick="switchFamilyAngelTab('angel', this)">Angel Connections</button>
                    <button type="button" class="inner-tab" data-fa-tab="emergencies" onclick="switchFamilyAngelTab('emergencies', this)">Emergency Requests</button>
                </div>
                <div class="table-container" id="family-angel-table-wrap">
                    <p class="empty-panel">Loading care connections...</p>
                </div>
            </div>

            <!-- RX SHARES -->
            <div id="section-rx-shares" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>Pharmacy Rx Shares</h2>
                        <p class="muted-subtitle">Inspect patient-issued barcode and direct prescription authorizations and revoke expired or unwanted access.</p>
                    </div>
                    <div class="filter-controls">
                        <select id="filter-rx-status" class="search-input">
                            <option value="all">All Shares</option>
                            <option value="active">Active</option>
                            <option value="revoked">Revoked</option>
                        </select>
                        <input type="text" class="search-input" id="search-rx-shares" placeholder="Search patient or pharmacy...">
                    </div>
                </div>
                <div class="table-container">
                    <table class="modern-table">
                        <thead>
                            <tr>
                                <th>Share ID</th>
                                <th>Patient</th>
                                <th>Pharmacy / Scope</th>
                                <th>Expires</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody id="rx-shares-table-body">
                            <tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading Rx shares...</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- SYSTEM & AUDIT LOGS -->
            <div id="section-logs" class="content-section">
                <div class="section-header">
                    <div>
                        <h2>System Audit Logs</h2>
                        <p class="muted-subtitle">Immutable trail of administrative actions and clinical record/prescription accesses.</p>
                    </div>
                    <div class="filter-controls">
                        <input type="text" class="search-input" id="search-audit-logs" placeholder="Filter logs by action, actor, or target...">
                    </div>
                </div>
                <div class="inner-tabs" role="tablist" aria-label="Log source tabs">
                    <button type="button" class="inner-tab active" data-log-tab="admin" onclick="switchLogsTab('admin', this)">Admin Audit Trail</button>
                    <button type="button" class="inner-tab" data-log-tab="clinical" onclick="switchLogsTab('clinical', this)">Clinical Access Logs</button>
                </div>
                <div class="table-container" id="logs-table-wrap">
                    <p class="empty-panel">Loading audit trail...</p>
                </div>
            </div>
        </main>
    </div>

    <!-- INSPECT PROFILE MODAL -->
    <div id="inspect-modal" class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="inspect-modal-title">
        <div class="modal-content modal-wide">
            <div class="modal-header">
                <div>
                    <h3 id="inspect-modal-title">Account Overview</h3>
                    <p id="inspect-modal-subtitle" class="muted-subtitle">Loading account details...</p>
                </div>
                <button type="button" class="modal-close-btn" aria-label="Close modal" onclick="closeInspectModal()">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>
            <div id="inspect-modal-body">
                <p class="empty-panel">Loading...</p>
            </div>
            <div class="modal-actions" id="inspect-modal-actions">
                <button type="button" class="btn-cancel" onclick="closeInspectModal()">Close</button>
            </div>
        </div>
    </div>

    <!-- VERIFICATION DOCUMENT REVIEW MODAL -->
    <div id="document-modal" class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="doc-modal-title">
        <div class="modal-content modal-wide">
            <div class="modal-header">
                <div>
                    <h3 id="doc-modal-title">Review Documents</h3>
                    <p id="doc-modal-subtitle" class="muted-subtitle">User ID: ...</p>
                </div>
                <button type="button" class="modal-close-btn" aria-label="Close modal" onclick="closeDocModal()">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>

            <div id="doc-user-credentials" class="detail-kv-grid"></div>
            <div id="document-grid" class="doc-review-grid"></div>

            <div class="field-group" style="margin-top: 14px;">
                <label class="field-label" for="verify-rejection-reason">Review Note / Rejection Reason (shown to user if rejected or revoked)</label>
                <input type="text" id="verify-rejection-reason" class="search-input" style="width: 100%;" placeholder="e.g. License document is expired or illegible...">
            </div>

            <div class="modal-actions">
                <button type="button" class="btn-cancel" onclick="closeDocModal()">Close</button>
                <button type="button" class="btn-secondary" id="doc-revoke-btn" style="display:none;" onclick="processVerification('revoke', this)"><i class="fas fa-ban" aria-hidden="true"></i> Revoke Verification</button>
                <button type="button" class="btn-secondary" id="doc-reject-btn" onclick="processVerification('reject', this)"><i class="fas fa-times" aria-hidden="true"></i> Reject</button>
                <button type="button" class="btn-confirm" id="doc-approve-btn" onclick="processVerification('approve', this)"><i class="fas fa-check" aria-hidden="true"></i> Approve &amp; Verify</button>
            </div>
        </div>
    </div>

    <!-- DISCIPLINARY ACTION MODAL -->
    <div id="action-modal" class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div class="modal-content">
            <div class="modal-header">
                <div>
                    <h3 id="modal-title">Enforce Disciplinary Action</h3>
                    <p id="modal-desc" class="muted-subtitle">Adjust account status and feature privileges.</p>
                </div>
                <button type="button" class="modal-close-btn" aria-label="Close modal" onclick="closeModal()">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>

            <div id="action-form-fields">
                <div class="field-group">
                    <label class="field-label" for="action-type-select">Action Type</label>
                    <select id="action-type-select" class="search-input" style="width: 100%;" onchange="toggleActionFields()">
                        <option value="suspend">Suspend Account</option>
                        <option value="restrict">Restrict Features</option>
                        <option value="ban">Permanent Ban</option>
                    </select>
                </div>

                <div id="duration-container" class="field-group">
                    <label class="field-label" for="action-duration">Duration</label>
                    <select id="action-duration" class="search-input" style="width: 100%;">
                        <option value="1">24 Hours (1 Day)</option>
                        <option value="7">7 Days</option>
                        <option value="30">30 Days</option>
                    </select>
                </div>

                <div id="restriction-container" class="field-group" style="display: none;">
                    <span class="field-label">Features to Restrict</span>
                    <div class="checkbox-grid">
                        <label><input type="checkbox" class="restrict-cb" value="post"> Community Posting</label>
                        <label><input type="checkbox" class="restrict-cb" value="comment"> Commenting</label>
                        <label><input type="checkbox" class="restrict-cb" value="message"> Messaging</label>
                        <label><input type="checkbox" class="restrict-cb" value="community"> Community Access</label>
                        <label><input type="checkbox" class="restrict-cb" value="appointment"> Appointments</label>
                        <label><input type="checkbox" class="restrict-cb" value="report"> Medical Uploads</label>
                        <label><input type="checkbox" class="restrict-cb" value="search"> Directory Search</label>
                        <label><input type="checkbox" class="restrict-cb" value="all"> All Platform Features</label>
                    </div>
                </div>

                <div class="field-group">
                    <label class="field-label" for="action-reason">Reason for Action (Visible to User)</label>
                    <textarea id="action-reason" class="search-input" style="width: 100%; height: 84px; resize: vertical;" placeholder="State the objective reason for this action..."></textarea>
                </div>
            </div>

            <div class="modal-actions">
                <button type="button" class="btn-cancel" onclick="closeModal()">Cancel</button>
                <button type="button" class="btn-confirm btn-danger" id="modal-confirm-btn">Enforce Action</button>
            </div>
        </div>
    </div>

    <!-- RESET PASSWORD MODAL -->
    <div id="reset-password-modal" class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="reset-modal-title">
        <div class="modal-content">
            <div class="modal-header">
                <div>
                    <h3 id="reset-modal-title">Reset Password</h3>
                    <p class="muted-subtitle">Assign a new secure password for this account.</p>
                </div>
                <button type="button" class="modal-close-btn" aria-label="Close modal" onclick="closeResetModal()">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>
            <div class="field-group">
                <label class="field-label" for="new-password-input">New Password</label>
                <input type="password" id="new-password-input" class="search-input" style="width:100%;" minlength="12" maxlength="72" placeholder="Minimum 12 characters">
            </div>
            <div class="modal-actions">
                <button type="button" class="btn-cancel" onclick="closeResetModal()">Cancel</button>
                <button type="button" class="btn-confirm" id="confirm-reset-btn">Update Password</button>
            </div>
        </div>
    </div>

    <!-- GENERIC ADMIN MUTATION CONFIRM MODAL -->
    <div id="admin-confirm-modal" class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title">
        <div class="modal-content">
            <div class="modal-header">
                <div>
                    <h3 id="confirm-modal-title">Confirm Administrative Action</h3>
                    <p id="confirm-modal-desc" class="muted-subtitle">Please confirm and record an objective reason.</p>
                </div>
                <button type="button" class="modal-close-btn" aria-label="Close modal" onclick="closeConfirmModal()">
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
                </button>
            </div>
            <div class="field-group">
                <label class="field-label" for="confirm-modal-reason">Audit Reason</label>
                <textarea id="confirm-modal-reason" class="search-input" style="width:100%; height:84px; resize:vertical;" placeholder="Record why this administrative change is being applied..."></textarea>
            </div>
            <div class="modal-actions">
                <button type="button" class="btn-cancel" onclick="closeConfirmModal()">Cancel</button>
                <button type="button" class="btn-confirm btn-danger" id="confirm-modal-submit">Confirm</button>
            </div>
        </div>
    </div>

    <script src="dashboard.js?v=20261118b"></script>
</body>
</html>
