package block

import "errors"

var ErrNotFound = errors.New("person not found")
var ErrCannotBlock = errors.New("cannot block person")
var ErrPersonBlocked = errors.New("person blocked")
