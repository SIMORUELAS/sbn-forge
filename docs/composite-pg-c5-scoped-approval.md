# C5 scoped approval v2

Separate purpose and signed state digest for prepare, initialize and startup. Startup recomputes the post-initialization review rather than using the pre-initialization plan alone. Existing v1 reviews remain non-authorizing; no physical ledger or execution path accepts v2 yet. Caller-provided pin is not independent trust. Provisioning and certification require separate future contracts. Tests initially cover preparation and generic signature rejection; initialize/startup scope coverage remains required before integration certification.
